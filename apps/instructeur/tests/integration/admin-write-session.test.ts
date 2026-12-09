import { sessionReference } from "@pitchou/server/session.ts";
import { expect, test, vi } from "vitest";
import { withAdminWriteAccess } from "../../../admin/src/lib/server/writeAccess.ts";
import { admin } from "../helpers/administration.ts";
import { db } from "../setup/db.ts";

test("the session stays locked while an authorized admin change runs", async () => {
  const { id, token } = await admin();
  const reference = sessionReference(token);
  const locals = { user: { id }, sessionReference: reference };
  const availableSession = () =>
    db.transaction((trx) =>
      trx("session").where({ id: reference }).forUpdate().skipLocked().first("id"),
    );

  await expect(
    withAdminWriteAccess(locals, "admin:activites:manage", async (_trx, actor) => {
      expect(await availableSession()).toBeUndefined();
      return actor.id;
    }),
  ).resolves.toBe(id);
  expect(await availableSession()).toEqual({ id: reference });
});

test("the admin write guard refuses an expired session", async () => {
  const { id, token } = await admin();
  const reference = sessionReference(token);
  await db("session")
    .where({ id: reference })
    .update({ date_expired: new Date(0) });
  const write = vi.fn();

  await expect(
    withAdminWriteAccess(
      { user: { id }, sessionReference: reference },
      "admin:activites:manage",
      write,
    ),
  ).rejects.toMatchObject({ status: 403 });
  expect(write).not.toHaveBeenCalled();
});
