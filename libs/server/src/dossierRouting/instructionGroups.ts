import { createHash } from "node:crypto";
import type { Knex } from "knex";
import type { InstructionGroup, InstructionGroupUpdate } from "@pitchou/types/capabilities.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import { recalculateAssignments } from "../dossierRouting.ts";
import { permissionSql } from "./access.ts";
import { writeGroupOverride } from "./overrides.ts";

async function instructionScope(trx: Knex.Transaction, dossierId: number) {
  const groups = await trx("groupe_instructeurs as g")
    .leftJoin("edge_groupe_instructeurs__dossier as e", (join) =>
      join.on("e.groupe_instructeurs", "g.id").andOnVal("e.dossier", dossierId),
    )
    .where("g.active", true)
    .whereRaw("e.access_level IS DISTINCT FROM 'read'")
    .orderBy("g.name")
    .select<{ id: string; name: string; assigned: boolean }[]>(
      "g.id",
      "g.name",
      trx.raw("e.dossier IS NOT NULL as assigned"),
    );
  // A concurrent transfer must not let a stale form overwrite new grants.
  const assigned = groups.filter((group) => group.assigned).map(({ id }) => id);
  const version = createHash("sha256")
    .update(JSON.stringify([dossierId, assigned.toSorted()]))
    .digest("hex");
  return { groups, version };
}

export async function listInstructionGroups(trx: Knex.Transaction, dossierId: number) {
  const { groups, version } = await instructionScope(trx, dossierId);
  const coverage = await trx("groupe_departement")
    .select("groupe_instructeurs", "department")
    .union(
      trx("group_routing_rule")
        .where("access_level", "instruct")
        .select("groupe_instructeurs", trx.raw("unnest(departments) as department")),
    )
    .orderBy("department");
  const byGroup = Map.groupBy(coverage, (row) => row.groupe_instructeurs);
  return {
    version,
    groups: groups.map((group): InstructionGroup => ({
      ...group,
      departments: byGroup.get(group.id)?.map((row) => row.department) ?? [],
    })),
  };
}

// A personal arrival also covers dossiers predating notification_arrival. Never reset
// the read state of other groups or acknowledge any changes made by the applicant.
async function markGroupArrivals(trx: Knex.Transaction, dossierId: number, added: string[]) {
  if (added.length === 0) return;
  await trx.raw(
    `INSERT INTO notification (dossier, personne, group_arrival_at, arrival_viewed, viewed)
     SELECT DISTINCT e.dossier, m.user_id, now(), false, false
     FROM edge_groupe_instructeurs__dossier e
     JOIN user_groupe m ON m.groupe_instructeurs = e.groupe_instructeurs
     WHERE e.dossier = ? AND e.groupe_instructeurs = ANY(?::uuid[])
       AND ${permissionSql("m.user_id", "dossier:read")}
     ON CONFLICT (dossier, personne) DO UPDATE SET
       group_arrival_at = EXCLUDED.group_arrival_at, arrival_viewed = false, viewed = false`,
    [dossierId, added],
  );
}

// Called after the route has locked and rechecked instruction access.
export async function updateInstructionGroups(
  trx: Knex.Transaction,
  actor: UserId,
  dossierId: number,
  update: InstructionGroupUpdate,
) {
  const { groups, version } = await instructionScope(trx, dossierId);
  if (version !== update.version) return "stale";
  const selected = new Set(update.ids);
  if (selected.size === 0 || selected.size !== groups.filter(({ id }) => selected.has(id)).length)
    return "invalid";
  const added: string[] = [];
  for (const { id, assigned } of groups) {
    if (assigned === selected.has(id)) continue;
    if (!assigned) added.push(id);
    await writeGroupOverride(
      trx,
      actor,
      dossierId,
      id,
      assigned ? "exclude" : "include",
      "instruct",
    );
  }
  await recalculateAssignments(trx, { dossiers: [dossierId] });
  await markGroupArrivals(trx, dossierId, added);
  return "saved";
}
