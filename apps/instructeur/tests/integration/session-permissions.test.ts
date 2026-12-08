import { createSession, readSession } from "@pitchou/server/session.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import { expect, test, vi } from "vitest";
import { createGroupeInstructeurs } from "../factories/index.ts";
import { db } from "../setup/db.ts";

test("one query checks the session and reads its effective permissions and active groups", async () => {
  const email = "session-permissions@example.test";
  const [{ id: userId }] = await db("auth_user")
    .insert({ email, active: true, first_names: "Camille", last_name: "Martin" })
    .returning<{ id: UserId }[]>("id");
  const active = await createGroupeInstructeurs(db, { name: "Groupe actif" });
  const archived = await createGroupeInstructeurs(db, { name: "Groupe archivé" });
  await db("groupe_instructeurs").where({ id: archived.id }).update({ active: false });
  await db("user_groupe").insert([
    { user_id: userId, groupe_instructeurs: active.id },
    { user_id: userId, groupe_instructeurs: archived.id },
  ]);
  await db("auth_permission_bundle").insert({ user_id: userId, bundle: "instructeur" });
  await db("auth_permission").insert({ user_id: userId, permission: "admin:access" });
  await db("auth_permission_exclusion").insert({ user_id: userId, permission: "dossier:instruct" });
  const token = await createSession({ userId, email, name: "Camille Martin", idToken: null }, db);

  const onQuery = vi.fn();
  db.on("query", onQuery);
  try {
    await expect(readSession(token, db)).resolves.toMatchObject({
      id: userId,
      email,
      name: "Camille Martin",
      permissions: ["dossier:read", "admin:access"],
      groupes: [active],
    });
    expect(onQuery).toHaveBeenCalledOnce();
  } finally {
    db.removeListener("query", onQuery);
  }

  await db("session")
    .where({ user_id: userId })
    .update({ date_expired: new Date(0) });
  await expect(readSession(token, db)).resolves.toBeNull();
});
