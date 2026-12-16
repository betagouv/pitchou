import { createHash } from "node:crypto";
import type { Knex } from "knex";
import type { InstructionGroup, DossierFollowerCandidate } from "@pitchou/types/capabilities.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import { recalculateAssignments } from "../dossierRouting.ts";
import { permissionSql } from "./access.ts";
import { writeGroupOverride } from "./overrides.ts";

function distinguishNames(groups: InstructionGroup[]) {
  // Compare all eligible groups before separating selected groups from search results.
  for (const matches of Map.groupBy(groups, (group) => group.name).values()) {
    if (matches.length === 1) continue;
    const byCoverage = Map.groupBy(matches, ({ departments }) =>
      departments.length > 20 ? `${departments.length} départements` : departments.join(", "),
    );
    for (const [coverage, peers] of byCoverage) {
      const label = coverage || "sans département défini";
      const prefixes = new Set(peers.map(({ id }) => id.slice(0, 8)));
      for (const group of peers) {
        const id = prefixes.size === peers.length ? group.id.slice(0, 8) : group.id;
        const suffix = peers.length === 1 ? label : `${label} · ${id}`;
        group.name = `${group.name} (${suffix})`;
      }
    }
  }
}

export async function instructionScope(
  trx: Knex.Transaction,
  dossierId: number,
  followers: DossierFollowerCandidate[],
) {
  const rows = await trx("groupe_instructeurs as g")
    .leftJoin("edge_groupe_instructeurs__dossier as e", (join) =>
      join.on("e.groupe_instructeurs", "g.id").andOnVal("e.dossier", dossierId),
    )
    .leftJoin("dossier_group_override as o", (join) =>
      join.on("o.groupe_instructeurs", "g.id").andOnVal("o.dossier", dossierId),
    )
    .where("g.active", true)
    .whereRaw("e.access_level IS DISTINCT FROM 'read'")
    .orderBy(["g.name", "g.id"])
    .select<{ id: string; name: string; assigned: boolean }[]>(
      "g.id",
      "g.name",
      "o.mode",
      "o.access_level",
      trx.raw("e.dossier IS NOT NULL as assigned"),
    );
  const coverage = await trx("groupe_departement")
    .select("groupe_instructeurs", "department")
    .union(
      trx("group_routing_rule")
        .where("access_level", "instruct")
        .select("groupe_instructeurs", trx.raw("unnest(departments) as department")),
    )
    .orderBy("department");
  const byGroup = Map.groupBy(coverage, (row) => row.groupe_instructeurs);
  const groups = rows.map(({ id, name, assigned }) => ({
    id,
    name,
    assigned,
    departments: byGroup.get(id)?.map((row) => row.department) ?? [],
  }));
  distinguishNames(groups);
  // Both tabs replace a selection. Include every available choice, even if
  // the user edited only one tab, so an unseen follow cannot be removed.
  const version = createHash("sha256")
    .update(JSON.stringify([dossierId, rows, groups, followers]))
    .digest("hex");
  return { groups, version };
}

type InstructionScope = Awaited<ReturnType<typeof instructionScope>>;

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
  { groups }: InstructionScope,
  ids: string[],
) {
  const selected = new Set(ids);
  if (selected.size === 0 || selected.size !== groups.filter(({ id }) => selected.has(id)).length)
    return undefined;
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
  return { hasArrivals: added.length > 0 };
}
