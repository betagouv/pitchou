import type { RequestEvent } from "@sveltejs/kit";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createSessionIfActive, deleteSession } from "@pitchou/server/session.ts";
import { connectUser, getSessionUser, IdentityEmailConflictError } from "@pitchou/server/users.ts";
import {
  buildAuthorizationUrl,
  buildLogoutUrl,
  exchangeCodeAndFetchUser,
} from "#lib/server/proconnect.ts";
import {
  clearSessionCookie,
  readSessionToken,
  readTransaction,
  setSessionCookie,
  setTransaction,
} from "#lib/server/session.ts";
import { GET as callback } from "./callback/+server.ts";
import { GET as login } from "./proconnect/+server.ts";
import { POST as logout } from "./logout/+server.ts";

vi.mock("@pitchou/server/session.ts", () => ({
  createSessionIfActive: vi.fn(),
  deleteSession: vi.fn(),
}));
vi.mock(import("@pitchou/server/users.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  connectUser: vi.fn(),
  getSessionUser: vi.fn(),
}));
vi.mock("#lib/server/proconnect.ts", () => ({
  randomToken: () => "random-token",
  buildAuthorizationUrl: vi.fn(),
  buildLogoutUrl: vi.fn(),
  exchangeCodeAndFetchUser: vi.fn(),
}));
vi.mock("#lib/server/session.ts", () => ({
  clearSessionCookie: vi.fn(),
  readSessionToken: vi.fn(),
  readTransaction: vi.fn(),
  clearTransaction: vi.fn(),
  setSessionCookie: vi.fn(),
  setTransaction: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("__PITCHOU_ORIGIN__", null);
});
afterEach(() => vi.unstubAllGlobals());

function request<Route extends "/auth/proconnect" | "/auth/callback" | "/auth/logout">(
  path: Route,
  search = "",
) {
  const url = new URL(path + search, "https://admin.example.fr");
  return {
    url,
    request: new Request(url, {
      method: path === "/auth/logout" ? "POST" : "GET",
      headers: { origin: url.origin },
    }),
    cookies: {},
  } as RequestEvent<Record<string, never>, Route>;
}

test("login redirects to ProConnect using SvelteKit's real redirect helper", async () => {
  const location = "https://proconnect.example.fr/api/v2/authorize?state=random-token";
  vi.mocked(buildAuthorizationUrl).mockResolvedValue(location);
  const event = request("/auth/proconnect", "?redirectTo=/dossiers");

  await expect(login(event)).rejects.toMatchObject({ status: 302, location });
  expect(setTransaction).toHaveBeenCalledWith(event.cookies, {
    state: "random-token",
    nonce: "random-token",
    redirectTo: "/dossiers",
  });
});

const identity = {
  issuer: "https://proconnect.example.fr",
  subject: "subject",
  email: "agent@example.fr",
  firstNames: "Camille",
  lastName: "Martin",
  name: "Camille Martin",
  idToken: "signed-token",
};

test.each([
  { outcome: "uses the home page for an external return URL", token: "session", location: "/" },
  {
    outcome: "refuses access when the account is now disabled",
    token: null,
    location: "/auth/acces-refuse",
  },
])("the callback $outcome", async ({ token, location }) => {
  const account = {
    id: 7 as Awaited<ReturnType<typeof connectUser>>["id"],
    email: identity.email,
    first_names: identity.firstNames,
    last_name: identity.lastName,
    active: true,
    first_login_at: null,
    last_login_at: null,
  };
  vi.mocked(readTransaction).mockResolvedValue({
    state: "state",
    nonce: "nonce",
    redirectTo: "https://example.test/dossiers",
  });
  vi.mocked(exchangeCodeAndFetchUser).mockResolvedValue(identity);
  vi.mocked(connectUser).mockResolvedValue(account);
  vi.mocked(getSessionUser).mockResolvedValue({
    ...account,
    name: identity.name,
    permissions: ["admin:access"],
    groupes: [],
  });
  vi.mocked(createSessionIfActive).mockResolvedValue(token);

  await expect(callback(request("/auth/callback", "?code=code&state=state"))).rejects.toMatchObject(
    { status: 303, location },
  );
  expect(setSessionCookie).toHaveBeenCalledTimes(token ? 1 : 0);
});

test("the callback explains a ProConnect email conflict without creating a session", async () => {
  vi.mocked(readTransaction).mockResolvedValue({
    state: "state",
    nonce: "nonce",
    redirectTo: "/",
  });
  vi.mocked(exchangeCodeAndFetchUser).mockResolvedValue(identity);
  const conflict = new IdentityEmailConflictError();
  vi.mocked(connectUser).mockRejectedValue(conflict);

  await expect(callback(request("/auth/callback", "?code=code&state=state"))).rejects.toMatchObject(
    { status: 409, body: { message: conflict.message } },
  );
  expect(createSessionIfActive).not.toHaveBeenCalled();
  expect(setSessionCookie).not.toHaveBeenCalled();
});

test("logout clears the local session and redirects to ProConnect", async () => {
  const location = "https://proconnect.example.fr/api/v2/session/end";
  vi.mocked(readSessionToken).mockReturnValue("session-token");
  vi.mocked(deleteSession).mockResolvedValue("id-token");
  vi.mocked(buildLogoutUrl).mockResolvedValue(location);
  const event = request("/auth/logout");

  await expect(logout(event)).rejects.toMatchObject({ status: 303, location });
  expect(deleteSession).toHaveBeenCalledWith("session-token");
  expect(clearSessionCookie).toHaveBeenCalledWith(event.cookies);
});

test("logout without an identity token keeps the internal login fallback", async () => {
  await expect(logout(request("/auth/logout"))).rejects.toMatchObject({
    status: 303,
    location: "/auth/login",
  });
  expect(buildLogoutUrl).not.toHaveBeenCalled();
});

test("logout requires an origin before changing the session", async () => {
  const event = request("/auth/logout");
  event.request.headers.delete("origin");

  await expect(logout(event)).rejects.toMatchObject({ status: 403 });
  expect(deleteSession).not.toHaveBeenCalled();
  expect(clearSessionCookie).not.toHaveBeenCalled();
});
