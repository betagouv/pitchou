import { beforeEach, expect, test, vi } from "vitest";
import type { Knex } from "knex";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { Permission, SessionUser, UserId } from "@pitchou/types/permissions.ts";
import { readAdminDossierUserAccess } from "./dossierAccess.ts";

const mocks = vi.hoisted(() => ({ transaction: vi.fn(), session: vi.fn(), list: vi.fn() }));
vi.mock("@pitchou/server/database.ts", () => ({
  directDatabaseConnection: { transaction: mocks.transaction },
}));
vi.mock("@pitchou/server/users.ts", () => ({ getSessionUserBySessionId: mocks.session }));
vi.mock("@pitchou/server/administration.ts", () => ({ listDossierUserAccess: mocks.list }));

const dossierId = 42 as DossierId;
const transaction = {} as Knex.Transaction;
const user: SessionUser = {
  id: 2 as UserId,
  email: "admin@example.test",
  name: "Camille",
  first_names: "Camille",
  last_name: null,
  active: true,
  first_login_at: null,
  last_login_at: null,
  permissions: ["admin:access", "groups:manage"],
  groupes: [],
};
const locals = { user, sessionReference: "fixture-session" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation((run) => run(transaction));
});

test.each([true, false])(
  "reads dossier grants with the current group permission (%s)",
  async (canManageGroups) => {
    const permissions: Permission[] = canManageGroups
      ? ["admin:access", "groups:manage"]
      : ["admin:access"];
    const access = { grants: [], users: [] };
    mocks.session.mockResolvedValue({ user: { ...user, permissions } });
    mocks.list.mockResolvedValue(access);

    await expect(readAdminDossierUserAccess(dossierId, locals)).resolves.toEqual(access);
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "repeatable read",
      readOnly: true,
    });
    expect(mocks.session).toHaveBeenCalledWith(locals.sessionReference, transaction);
    expect(mocks.list).toHaveBeenCalledWith(dossierId, {
      database: transaction,
      includeCandidates: canManageGroups,
    });
  },
);

test.each([
  { description: "the session has expired", session: null },
  { description: "the account lost admin access", session: { user: { ...user, permissions: [] } } },
])("reads no dossier grants when $description", async ({ session }) => {
  mocks.session.mockResolvedValue(session);

  await expect(readAdminDossierUserAccess(dossierId, locals)).rejects.toMatchObject({
    status: 403,
  });
  expect(mocks.list).not.toHaveBeenCalled();
});
