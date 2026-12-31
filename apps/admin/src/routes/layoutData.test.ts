import type { Permission, SessionUser, UserId } from "@pitchou/types/permissions.ts";
import { expect, test, vi } from "vitest";
import { load } from "./+layout.server.ts";

const account: SessionUser = {
  id: 1 as UserId,
  email: "admin-layout@example.org",
  active: true,
  name: "Example User",
  first_names: "Example",
  last_name: "User",
  first_login_at: new Date("2026-01-01"),
  last_login_at: new Date("2026-01-02"),
  groupes: [{ id: "test-group", name: "Groupe de test" }],
  permissions: ["admin:access", "users:manage"],
};

async function loadLayout(user: SessionUser | null, sidebar?: string) {
  const cookies = {
    get: (name: string) => (name === "pitchou-admin-sidebar" ? sidebar : undefined),
  };
  return load({ locals: { user }, cookies, depends: vi.fn() } as unknown as Parameters<
    typeof load
  >[0]);
}

test("the admin layout sends only the account email and permissions", async () => {
  const data = await loadLayout(account);
  expect(data?.isAdmin).toBe(true);
  expect(data?.user).toEqual({ email: account.email, permissions: account.permissions });
});

test("accounts without admin access keep the account menu with no admin permissions", async () => {
  const permissions: Permission[] = ["dossier:read"];
  const data = await loadLayout({ ...account, permissions });
  expect(data?.isAdmin).toBe(false);
  expect(data?.user).toEqual({ email: account.email, permissions: [] });
});

test("the signed-out layout has no account data", async () => {
  const data = await loadLayout(null);
  expect(data?.isAdmin).toBe(false);
  expect(data?.user).toBeNull();
});

test("the layout restores the collapsed sidebar from its cookie", async () => {
  expect((await loadLayout(account, "collapsed"))?.sidebarCollapsed).toBe(true);
  expect((await loadLayout(account))?.sidebarCollapsed).toBe(false);
});
