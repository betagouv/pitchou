import { createSession, readSession } from "@pitchou/server/session.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import { expect, test } from "vitest";
import { db } from "../setup/db.ts";

test("a live session renews when due and keeps its new expiry on the next read", async () => {
  const email = "session-renewal@example.test";
  const [{ id: userId }] = await db("auth_user")
    .insert({ email, active: true })
    .returning<{ id: UserId }[]>("id");
  const token = await createSession({ userId, email, name: "Camille Martin", idToken: null }, db);
  const expiresSoon = new Date(Date.now() + 60 * 60 * 1000);
  const sessionRow = () => db("session").where({ user_id: userId });
  await sessionRow().update({ date_expired: expiresSoon });

  await expect(readSession(token, db)).resolves.toMatchObject({ id: userId });
  const { date_expired: renewedExpiry } = await sessionRow().first("date_expired");
  expect(renewedExpiry.getTime()).toBeGreaterThan(expiresSoon.getTime());

  await expect(readSession(token, db)).resolves.toMatchObject({ id: userId });
  expect(await sessionRow().first("date_expired")).toEqual({ date_expired: renewedExpiry });
});
