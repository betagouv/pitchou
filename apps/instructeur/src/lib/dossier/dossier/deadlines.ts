import { RequestError } from "#lib/shared/http.ts";
import { store, type PitchouState } from "#lib/state/store.svelte.ts";
import type { DossierFull } from "@pitchou/types/API_Pitchou.ts";

type Id = DossierFull["id"];
type Deadline = DossierFull["next_due_date"];
type Queue = {
  capabilities: PitchouState["capabilities"];
  tail?: Promise<void>;
  latest: Deadline;
  confirmed: Deadline;
  denied: boolean;
  successfulSaves: number;
};

const queues = new Map<Id, Queue>();

function currentQueue(id: Id) {
  const queue = queues.get(id);
  return queue?.capabilities === store.capabilities ? queue : undefined;
}

export function forgetDeadline(id: Id) {
  queues.delete(id);
}

// Keep the newest edit visible while saving. Only the last failure may roll
// back, and it must restore a confirmed value, never an earlier pending edit.
export function saveDeadline(
  id: Id,
  date: Deadline,
  previous: Deadline,
  save: () => Promise<void>,
): Promise<void> {
  const { capabilities, dossierSummaries } = store;
  const queue: Queue = currentQueue(id) ?? {
    capabilities,
    latest: date,
    confirmed: previous,
    denied: false,
    successfulSaves: 0,
  };
  queues.set(id, queue);
  queue.latest = date;

  async function run() {
    const summary = store.dossierSummaries.get(id);
    const full = store.fullDossiers.get(id);
    if (
      queue !== currentQueue(id) ||
      queue.denied ||
      (summary && summary.access !== "complet") ||
      (full && full.access !== "complet")
    )
      throw new Error("Les droits d'accès au dossier ont changé.");
    try {
      await save();
      queue.confirmed = date;
      queue.successfulSaves++;
    } catch (error) {
      if (error instanceof RequestError && [401, 403, 404].includes(error.status))
        queue.denied = true;
      throw error;
    }
  }

  const write = queue.tail ? queue.tail.then(run, run) : run();
  queue.tail = write;
  return write
    .catch((error) => {
      if (queue === currentQueue(id) && queue.tail === write && queue.confirmed !== date) {
        const current = store.fullDossiers.get(id);
        if (current?.access === "complet" && current.next_due_date === date)
          store.fullDossiers.set(id, { ...current, next_due_date: queue.confirmed });
        const summary = dossierSummaries.get(id);
        if (
          store.dossierSummaries === dossierSummaries &&
          summary?.access === "complet" &&
          summary.next_due_date === date
        )
          dossierSummaries.set(id, Object.freeze({ ...summary, next_due_date: queue.confirmed }));
      }
      throw error;
    })
    .finally(() => {
      if (queues.get(id)?.tail === write) queues.delete(id);
    });
}

// A detail read can start during one save and finish after it succeeds.
// Accept the other fields, but keep the latest deadline through that overlap.
export function captureDeadlineRead(id: Id) {
  const pending = currentQueue(id);
  const successfulSaves = pending?.successfulSaves;
  return (dossier: DossierFull) => {
    const queue = currentQueue(id);
    const savedDuringRead = pending && pending.successfulSaves !== successfulSaves;
    if (queue && !savedDuringRead) queue.confirmed = dossier.next_due_date;
    const date = queue ? queue.latest : savedDuringRead ? pending.confirmed : undefined;
    if (date === undefined || dossier.next_due_date === date) return dossier;
    return { ...dossier, next_due_date: date };
  };
}
