import type { Knex } from "knex";
import { lockDossierAccess, recalculateAssignments } from "@pitchou/server/dossierRouting.ts";

// Keep every recorded override and direct grant, including copies made before
// this migration. Only the derived routing edges can be rebuilt unambiguously.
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
  // Bound the number of bindings used by follow and email reconciliation.
  for (let offset = 0; offset < dossiers.length; offset += 1000) {
    await recalculateAssignments(trx, {
      dossiers: dossiers.slice(offset, offset + 1000),
      silent: true,
    });
  }
  // Invalidate authorization snapshots held by already-open browser tabs.
  await trx("administration_event").insert({
    action: "dossier_access_separated",
    data: JSON.stringify({ dossierCount: dossiers.length }),
  });
}

export async function down() {
  throw new Error("Restore a pre-migration backup with the matching application version.");
}
