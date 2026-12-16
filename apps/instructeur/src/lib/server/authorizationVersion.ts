import type { Knex } from "knex";
import type { SessionUser } from "@pitchou/types/permissions.ts";

export async function authorizationVersion(db: Knex, user: SessionUser) {
  // Only members of the group being assigned can gain or lose dossier access.
  // Reloading everyone else's session would discard unrelated drafts.
  const revision = await db("administration_event")
    .whereNot("action", "dossier_assignment_saved")
    .orWhereRaw("lower(data->>'groupe_instructeurs') = ANY(?::text[])", [
      user.groupes.map(({ id }) => id),
    ])
    .max("id as id")
    .first();
  return JSON.stringify([user.id, user.groupes, user.permissions, revision?.id]);
}
