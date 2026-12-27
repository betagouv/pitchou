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

export async function scheduledWindowStart(
  trx: Knex.Transaction,
  demarcheNumber: number,
  startedAt: Date,
) {
  const state = await trx<SynchronizationState>(table)
    .where("demarche_number", demarcheNumber)
    .first();
  if (!state) throw new Error("État de synchronisation absent.");
  const usualStart = sub(startedAt, { hours: 12 });
  return state.scheduled_checkpoint < usualStart ? state.scheduled_checkpoint : usualStart;
}

// Changes made while DN pages were being read must be visible to the next import.
export async function advanceCheckpoint(
  trx: Knex.Transaction,
  demarcheNumber: number,
  startedAt: Date,
) {
  await trx(table)
    .where("demarche_number", demarcheNumber)
    .where("scheduled_checkpoint", "<", startedAt)
    .update({ scheduled_checkpoint: startedAt });
}
