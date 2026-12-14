import type { Knex } from "knex";
import type { SessionUser } from "@pitchou/types/permissions.ts";

export async function authorizationVersion(db: Knex, user: SessionUser) {
  const revision = await db("administration_event").max("id as id").first();
  return JSON.stringify([user.id, user.groupes, user.permissions, revision?.id]);
}
