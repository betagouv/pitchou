import { createSessionIfActive } from "@pitchou/server/session.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import { expect, test } from "vitest";
import { db } from "../setup/db.ts";

test("only an active account gets a session", async () => {
  const email = "session-issuance@example.test";
  const [{ id: userId }] = await db("auth_user")
    .insert({ email, active: false })
    .returning<{ id: UserId }[]>("id");
  const session = { userId, email, name: "Camille Martin", idToken: null };

  await expect(createSessionIfActive(session, db)).resolves.toBeNull();
  expect(await db("session").where({ user_id: userId })).toHaveLength(0);

  await db("auth_user").where({ id: userId }).update({ active: true });

  await expect(createSessionIfActive(session, db)).resolves.toEqual(expect.any(String));
  expect(await db("session").where({ user_id: userId })).toHaveLength(1);
});
