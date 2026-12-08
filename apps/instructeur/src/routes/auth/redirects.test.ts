import type { RequestEvent } from "@sveltejs/kit";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { deleteSession } from "@pitchou/server/session.ts";
import { buildAuthorizationUrl, buildLogoutUrl } from "#lib/server/proconnect.ts";
import { clearSessionCookie, readSessionToken, setTransaction } from "#lib/server/session.ts";
import { GET as login } from "./proconnect/+server.ts";
import { POST as logout } from "./logout/+server.ts";

vi.mock("@pitchou/server/session.ts", () => ({ deleteSession: vi.fn() }));
vi.mock("#lib/server/proconnect.ts", () => ({
  randomToken: () => "random-token",
  buildAuthorizationUrl: vi.fn(),
  buildLogoutUrl: vi.fn(),
}));
vi.mock("#lib/server/session.ts", () => ({
  clearSessionCookie: vi.fn(),
  readSessionToken: vi.fn(),
  setTransaction: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("__PITCHOU_ORIGIN__", null);
});
afterEach(() => vi.unstubAllGlobals());

function request<Route extends "/auth/proconnect" | "/auth/logout">(path: Route, search = "") {
  const url = new URL(path + search, "https://pitchou.example.fr");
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
  const event = request("/auth/proconnect", "?redirectTo=/mes-dossiers");

  await expect(login(event)).rejects.toMatchObject({ status: 302, location });
  expect(setTransaction).toHaveBeenCalledWith(event.cookies, {
    state: "random-token",
    nonce: "random-token",
    redirectTo: "/mes-dossiers",
  });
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
    location: "/connexion",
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
