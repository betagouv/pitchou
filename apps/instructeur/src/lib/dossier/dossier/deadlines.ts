import { RequestError } from "#lib/shared/http.ts";
import { store, type PitchouState } from "#lib/state/store.svelte.ts";
import type { DossierFull } from "@pitchou/types/API_Pitchou.ts";

type Id = DossierFull["id"];
type Deadline = DossierFull["next_due_date"];
type Queue = {
  capabilities: PitchouState["capabilities"];
  summaries: PitchouState["dossierSummaries"];
  tail?: Promise<void>;
  latest: Deadline;
  confirmed: Deadline;
  denied: boolean;
};

const queues = new Map<Id, Queue>();
// The notification queue serializes detail reads for each dossier in a session.
const reads = new Map<Id, { saved?: Deadline }>();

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
    summaries: dossierSummaries,
    latest: date,
    confirmed: previous,
    denied: false,
  };
  queues.set(id, queue);
  queue.latest = date;
  queue.summaries = dossierSummaries;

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
      const read = reads.get(id);
      if (read && queue === currentQueue(id)) read.saved = date;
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
        const summary = queue.summaries.get(id);
        if (
          store.dossierSummaries === queue.summaries &&
          summary?.access === "complet" &&
          summary.next_due_date === date
        )
          queue.summaries.set(id, Object.freeze({ ...summary, next_due_date: queue.confirmed }));
      }
      throw error;
    })
    .finally(() => {
      if (queues.get(id)?.tail === write) queues.delete(id);
    });
}

// Remember saves that finish during the request, even if they started after
// the GET began. A saved null clears the date.
export function captureDeadlineRead(id: Id) {
  const pending = currentQueue(id);
  const read: { saved?: Deadline } = {};
  reads.set(id, read);
  return {
    release() {
      if (reads.get(id) === read) reads.delete(id);
    },
    reconcile(dossier: DossierFull) {
      const queue = currentQueue(id);
      if (queue) {
        // setDossierFull will also publish the pending date to the current list.
        queue.summaries = store.dossierSummaries;
        // A GET started before the edit cannot supply its rollback date.
        if (queue === pending && read.saved === undefined) queue.confirmed = dossier.next_due_date;
      }
      const date = queue ? queue.latest : read.saved;
      if (date === undefined || dossier.next_due_date === date) return dossier;
      return { ...dossier, next_due_date: date };
    },
  };
}
