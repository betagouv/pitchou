import type { Knex } from "knex";
import { lockDossierAccess, recalculateAssignments } from "@pitchou/server/dossierRouting.ts";
import { groupAccessSql } from "@pitchou/server/dossierRouting/sql.ts";

// The previous router stored each project's effective groups on every dossier.
// Keep only the access that local routing would lose as an ordinary admin inclusion.
async function preserveInheritedGroups(trx: Knex.Transaction, dossiers: number[]) {
  const { rowCount } = await trx.raw(
    `WITH previous AS MATERIALIZED (
      SELECT e.dossier, e.groupe_instructeurs, e.access_level,
        ${groupAccessSql("d", "e.groupe_instructeurs")} AS local_level
      FROM edge_groupe_instructeurs__dossier e
      JOIN dossier d ON d.id = e.dossier
      JOIN groupe_instructeurs g ON g.id = e.groupe_instructeurs AND g.active
      WHERE e.dossier = ANY(?::integer[])
    )
    INSERT INTO dossier_group_override (dossier, groupe_instructeurs, mode, access_level)
    SELECT dossier, groupe_instructeurs, 'include', access_level FROM previous
    WHERE local_level IS NULL OR (local_level = 'read' AND access_level = 'instruct')
    ON CONFLICT (groupe_instructeurs, dossier) DO NOTHING`,
    [dossiers],
  );
  return rowCount as number;
}

export async function up(trx: Knex.Transaction) {
  await lockDossierAccess(trx);
  const dossiers: number[] = await trx("edge_dossier__projet")
    .whereIn(
      "projet",
      trx("edge_dossier__projet").select("projet").groupBy("projet").havingRaw("count(*) > 1"),
    )
    .orderBy("dossier")
    .pluck("dossier");
  if (dossiers.length === 0) return;
  let preservedGroupCount = 0;
  // Bound the number of bindings used by follow and email reconciliation.
  for (let offset = 0; offset < dossiers.length; offset += 1000) {
    const batch = dossiers.slice(offset, offset + 1000);
    preservedGroupCount += await preserveInheritedGroups(trx, batch);
    await recalculateAssignments(trx, { dossiers: batch, silent: true });
  }
  // Invalidate authorization snapshots held by already-open browser tabs.
  await trx("administration_event").insert({
    action: "dossier_access_separated",
    data: JSON.stringify({ dossierCount: dossiers.length, preservedGroupCount }),
  });
}

export async function down() {
  throw new Error("Restore a pre-migration backup with the matching application version.");
}
