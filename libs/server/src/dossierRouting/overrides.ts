import type { Knex } from "knex";
import type { AccessLevel, AssignmentMode } from "@pitchou/types/groupRouting.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import { audit } from "../administration/audit.ts";

// The caller authorizes the operation under the access lock and recalculates once per batch.
export async function writeGroupOverride(
  trx: Knex.Transaction,
  actor: UserId,
  dossierId: number,
  groupId: string,
  mode: AssignmentMode,
  accessLevel: AccessLevel,
) {
  const key = { dossier: dossierId, groupe_instructeurs: groupId };
  const before = await trx("dossier_group_override").where(key).first();
  if (mode === "auto") await trx("dossier_group_override").where(key).delete();
  else
    await trx("dossier_group_override")
      .insert({ ...key, mode, access_level: accessLevel })
      .onConflict(["groupe_instructeurs", "dossier"])
      .merge();
  await audit(trx, actor, "dossier_assignment_saved", {
    ...key,
    before: before ?? { mode: "auto" },
    after: mode === "auto" ? { mode } : { mode, access_level: accessLevel },
  });
}
