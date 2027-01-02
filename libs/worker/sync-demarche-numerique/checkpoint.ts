import type { InitialFiles } from "../synchronization-ds/initialFiles.ts";
import type { Knex } from "knex";
import { sub } from "date-fns/sub";
import type SynchronizationState from "@pitchou/types/database/public/DemarcheNumeriqueSynchronizationState.ts";

const table = "demarche_numerique_synchronization_state";

// Keep the initial window even if the first import after a reset rolls back.
export async function initializeCheckpoint(db: Knex, demarcheNumber: number) {
  await db(table)
    .insert({
      demarche_number: demarcheNumber,
      scheduled_checkpoint: sub(new Date(), { hours: 12 }),
    })
    .onConflict("demarche_number")
    .ignore();
}

export async function readCheckpoint(
  trx: Knex.Transaction,
  demarcheNumber: number,
  startedAt: Date,
) {
  const state = await trx<SynchronizationState>(table)
    .where("demarche_number", demarcheNumber)
    .first();
  if (!state) throw new Error("État de synchronisation absent.");
  const usualStart = sub(startedAt, { hours: 12 });
  return {
    scheduledStart:
      state.scheduled_checkpoint < usualStart ? state.scheduled_checkpoint : usualStart,
    pending: new Set(state.pending_dossier_numbers),
    initialFiles: state.pending_initial_files as InitialFiles,
  };
}

// Save retry order and discovery progress in the same transaction as the imported dossiers.
// Manual runs can resolve or add failures but never advance scheduled discovery.
export async function saveCheckpoint(
  trx: Knex.Transaction,
  demarcheNumber: number,
  { pending, initialFiles }: Awaited<ReturnType<typeof readCheckpoint>>,
  startedAt?: Date,
) {
  await trx(table)
    .where("demarche_number", demarcheNumber)
    .update({
      pending_dossier_numbers: [...pending],
      pending_initial_files: initialFiles,
      ...(startedAt && {
        scheduled_checkpoint: trx.raw("greatest(scheduled_checkpoint, ?)", [startedAt]),
      }),
    });
}

// Use a separate lock so DN reads and downloads never block instructor edits.
export async function acquireSyncLock(
  trx: Knex.Transaction,
  demarcheNumber: number,
  backfill: boolean,
) {
  const { rows } = await trx.raw(
    "select pg_try_advisory_xact_lock(hashtext('pitchou.dn.sync'), ?) as locked",
    [demarcheNumber],
  );
  if (rows[0].locked) return true;
  if (!backfill) return false;

  console.info("En attente de la fin de la synchronisation en cours.");
  await trx.raw("select pg_advisory_xact_lock(hashtext('pitchou.dn.sync'), ?)", [demarcheNumber]);
  return true;
}
