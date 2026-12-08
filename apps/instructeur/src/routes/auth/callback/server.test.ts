import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { IdentityEmailConflictError } from "@pitchou/server/users.ts";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  clear: vi.fn(),
  cookie: vi.fn(),
  exchange: vi.fn(),
  connect: vi.fn(),
  sessionUser: vi.fn(),
  createSessionIfActive: vi.fn(),
}));
vi.mock("#lib/server/session.ts", () => ({
  readTransaction: mocks.transaction,
  clearTransaction: mocks.clear,
  setSessionCookie: mocks.cookie,
}));
vi.mock("#lib/server/proconnect.ts", () => ({ exchangeCodeAndFetchUser: mocks.exchange }));
vi.mock(import("@pitchou/server/users.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  connectUser: mocks.connect,
  getSessionUser: mocks.sessionUser,
}));
vi.mock("@pitchou/server/session.ts", () => ({
  createSessionIfActive: mocks.createSessionIfActive,
}));
import { GET } from "./+server.ts";
const identity = {
  issuer: "https://proconnect.test",
  subject: "subject",
  email: "agent@example.org",
  firstNames: "Camille",
  lastName: "Martin",
  name: "Camille Martin",
  idToken: "signed-token",
};
function callback(state = "state") {
  return GET({
    url: new URL(`http://localhost/auth/callback?code=code&state=${state}`),
    cookies: {},
  } as Parameters<typeof GET>[0]);
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockResolvedValue({
    state: "state",
    nonce: "nonce",
    redirectTo: "/tous-les-dossiers",
  });
  mocks.exchange.mockResolvedValue(identity);
  mocks.connect.mockResolvedValue({ id: 7, active: true });
  mocks.createSessionIfActive.mockResolvedValue("session");
  mocks.sessionUser.mockResolvedValue({
    active: true,
    groupes: [{ id: "group" }],
    permissions: ["dossier:read", "dossier:instruct"],
  });
});
afterEach(() => vi.restoreAllMocks());

test("a failed ProConnect exchange logs a short warning and creates no session", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.exchange.mockRejectedValue(new Error("Synthetic confidential diagnostic"));

  await expect(callback()).rejects.toMatchObject({ status: 502 });
  expect(log).toHaveBeenCalledExactlyOnceWith("ProConnect callback failed");
  expect(mocks.connect).not.toHaveBeenCalled();
  expect(mocks.cookie).not.toHaveBeenCalled();
});

test("a ProConnect email conflict stops sign-in with a clear message", async () => {
  const conflict = new IdentityEmailConflictError();
  mocks.connect.mockRejectedValue(conflict);

  await expect(callback()).rejects.toMatchObject({
    status: 409,
    body: { message: conflict.message },
  });
  expect(mocks.createSessionIfActive).not.toHaveBeenCalled();
  expect(mocks.cookie).not.toHaveBeenCalled();
});

test("an instructor can sign in without admin permission", async () => {
  await expect(callback()).rejects.toMatchObject({ status: 303, location: "/tous-les-dossiers" });
  expect(mocks.connect).toHaveBeenCalledWith(identity);
  expect(mocks.createSessionIfActive).toHaveBeenCalledWith({
    userId: 7,
    email: identity.email,
    name: identity.name,
    idToken: identity.idToken,
  });
  expect(mocks.cookie).toHaveBeenCalledWith({}, "session");
});
test("a first login is recorded even when the account awaits access", async () => {
  mocks.sessionUser.mockResolvedValue({ groupes: [], permissions: [] });
  await expect(callback()).rejects.toMatchObject({ status: 303, location: "/auth/acces-refuse" });
  expect(mocks.connect).toHaveBeenCalledOnce();
  expect(mocks.createSessionIfActive).toHaveBeenCalledOnce();
});
test("an active account without dossier access returns to API settings", async () => {
  mocks.transaction.mockResolvedValue({
    state: "state",
    nonce: "nonce",
    redirectTo: "/parametres/api",
  });
  mocks.sessionUser.mockResolvedValue({ active: true, groupes: [], permissions: [] });
  await expect(callback()).rejects.toMatchObject({ status: 303, location: "/parametres/api" });
  expect(mocks.cookie).toHaveBeenCalledWith({}, "session");
});
test("disabled accounts cannot create sessions", async () => {
  mocks.transaction.mockResolvedValue({
    state: "state",
    nonce: "nonce",
    redirectTo: "/parametres/api",
  });
  mocks.connect.mockResolvedValue({ id: 7, active: false });
  await expect(callback()).rejects.toMatchObject({
    status: 303,
    location: "/auth/acces-refuse?reason=disabled",
  });
  expect(mocks.cookie).not.toHaveBeenCalled();
  expect(mocks.createSessionIfActive).not.toHaveBeenCalled();
});
test("the callback refuses access when session creation finds the account disabled", async () => {
  mocks.createSessionIfActive.mockResolvedValue(null);

  await expect(callback()).rejects.toMatchObject({
    status: 303,
    location: "/auth/acces-refuse?reason=disabled",
  });
  expect(mocks.cookie).not.toHaveBeenCalled();
});
test("invalid state never exchanges the authorization code", async () => {
  await expect(callback("wrong")).rejects.toMatchObject({ status: 400 });
  expect(mocks.exchange).not.toHaveBeenCalled();
  expect(mocks.clear).toHaveBeenCalledOnce();
});
test("a callback without its transaction cookie cannot be replayed", async () => {
  mocks.transaction.mockResolvedValue(null);
  await expect(callback()).rejects.toMatchObject({ status: 400 });
  expect(mocks.connect).not.toHaveBeenCalled();
});
