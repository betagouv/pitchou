import { captureDeadlineRead, forgetDeadline, saveDeadline } from "./dossier/deadlines.ts";
import { RequestError } from "#lib/shared/http.ts";
import { store, setDossierFull } from "#lib/state/store.svelte.ts";
import { enqueueNotificationRequest, formatNotification } from "./notification.ts";
import { registerReviewSnapshot } from "./notification/snapshot.ts";
import { parseFichierEspecesImpactees } from "@pitchou/common/impact_espece/parseFichierEspecesImpactees.ts";
import {
  loadActivitesMethodesMoyensDePoursuite,
  loadEspecesProtegeesList,
} from "#lib/especes/activitesMethodesMoyensDePoursuite.ts";
import { comparePhaseEventsNewestFirst } from "@pitchou/common/phases.ts";

import type { DossierFull, DossierSummary } from "@pitchou/types/API_Pitchou.ts";
import type { ResultatImportFichierEspeces } from "@pitchou/common/impact_espece/parseFichierEspecesImpactees.ts";

/**
 * Local writes race the background refreshes: a payload fetched before a save
 * must never overwrite it. Deadline-only edits are reconciled separately.
 * Other edits invalidate the whole response.
 */
const localWriteVersions = new Map<DossierFull["id"], number>();

export function recordLocalWrite(id: DossierFull["id"]) {
  localWriteVersions.set(id, (localWriteVersions.get(id) ?? 0) + 1);
}

// Concurrent edits share the same server snapshot until a detail read replaces or removes it.
const editedSnapshots = new Map<DossierFull["id"], symbol>();

function rollbackScope(id: DossierFull["id"]) {
  const { capabilities, dossierSummaries } = store;
  const snapshot = editedSnapshots.get(id) ?? Symbol();
  editedSnapshots.set(id, snapshot);
  return {
    current: () => capabilities === store.capabilities && editedSnapshots.get(id) === snapshot,
    summary: () =>
      store.dossierSummaries === dossierSummaries ? dossierSummaries.get(id) : undefined,
  };
}

export function updateDossier(dossier: DossierFull, updates: Partial<DossierFull>): Promise<void> {
  if (!store.capabilities.modifierDossier)
    throw new TypeError(`Capability modifierDossier manquante`);

  // optimistically modify the dossier in the store
  const updatedDossier: DossierFull = Object.assign({}, dossier, updates);
  if (updates.evenementsPhase) {
    updatedDossier.evenementsPhase = [...updates.evenementsPhase, ...dossier.evenementsPhase].sort(
      comparePhaseEventsNewestFirst,
    );
  }

  // The metric events of these changes are recorded by the server, along with the
  // historique of the dossier, so a single act is never reported twice.
  const scope = rollbackScope(dossier.id);
  if (updates.next_due_date === undefined || Object.keys(updates).length > 1)
    recordLocalWrite(dossier.id);
  setDossierFull(updatedDossier);

  const modify = store.capabilities.modifierDossier;
  const save = () => modify(dossier.id, updates);
  const saving =
    updates.next_due_date === undefined
      ? save()
      : saveDeadline(dossier.id, updates.next_due_date, dossier.next_due_date, save);
  return saving.catch((err) => {
    // On error, roll back the champs of this save only: restoring the whole
    // pre-save snapshot would also revert what another save merged meanwhile.
    const current = store.fullDossiers.get(dossier.id);
    if (scope.current() && current && current.access === dossier.access) {
      const keys = Object.keys(updates) as (keyof DossierFull)[];
      const unchanged = keys.filter(
        (key) => key !== "next_due_date" && current[key] === updatedDossier[key],
      );
      if (unchanged.length === 0) throw err;
      const revertedChamps = Object.fromEntries(unchanged.map((key) => [key, dossier[key]]));
      recordLocalWrite(dossier.id);
      const reverted = { ...current, ...revertedChamps };
      const summary = scope.summary();
      if (summary && summary.access === current.access) setDossierFull(reverted);
      else store.fullDossiers.set(dossier.id, reverted);
    }
    throw err;
  });
}

/**
 * Sets (or clears, with `null`) a dossier's next échéance from the list, where only the
 * summary is loaded. The summary and the full dossier — when it is cached — are updated
 * together, so the tile and the dossier page never disagree on the date.
 */
export function updateDossierNextDueDate(
  id: DossierSummary["id"],
  nextDueDate: Date | null,
): Promise<void> {
  if (!store.capabilities.modifierDossier)
    throw new TypeError(`Capability modifierDossier manquante`);

  const modify = store.capabilities.modifierDossier;
  const summary = store.dossierSummaries.get(id);
  const full = store.fullDossiers.get(id);

  if (summary) {
    store.dossierSummaries.set(id, Object.freeze({ ...summary, next_due_date: nextDueDate }));
  }
  if (full) store.fullDossiers.set(id, { ...full, next_due_date: nextDueDate });

  return saveDeadline(
    id,
    nextDueDate,
    summary ? summary.next_due_date : (full?.next_due_date ?? null),
    () => modify(id, { next_due_date: nextDueDate }),
  );
}

// Reopening waits for the server's current access decision.
export { refreshDossierFull as getDossierFull };

export async function refreshDossierFull(
  id: DossierFull["id"],
  options: { readOnly?: boolean } = {},
): Promise<DossierFull> {
  const writeVersion = localWriteVersions.get(id) ?? 0;
  const dossier = await enqueueNotificationRequest(id, () =>
    fetchDossierFullSnapshot(id, options, writeVersion),
  );
  if (!dossier) throw new Error("La session a changé pendant le chargement du dossier.");
  return dossier;
}

/** Internal fetch: the caller must hold this dossier's notification queue. */
export async function fetchDossierFullSnapshot(
  id: DossierFull["id"],
  { readOnly = false }: { readOnly?: boolean } = {},
  writeVersion = localWriteVersions.get(id) ?? 0,
): Promise<DossierFull> {
  const capabilities = store.capabilities;
  if (!capabilities.recupérerDossierComplet)
    throw new TypeError(`Capability recupérerDossierComplet manquante`);

  const deadline = captureDeadlineRead(id);
  let dossierFull: DossierFull;
  try {
    dossierFull = await capabilities.recupérerDossierComplet(id, readOnly);
  } catch (failure) {
    if (
      capabilities === store.capabilities &&
      failure instanceof RequestError &&
      [401, 403, 404].includes(failure.status)
    ) {
      editedSnapshots.delete(id);
      forgetDeadline(id);
      store.fullDossiers.delete(id);
      store.readOnlyDossiers.delete(id);
      store.dossierSummaries.delete(id);
      store.notificationByDossier.delete(id);
    }
    throw failure;
  } finally {
    deadline.release();
  }
  if (capabilities !== store.capabilities)
    throw new Error("La session a changé pendant le chargement du dossier.");

  if (dossierFull.access !== "complet") forgetDeadline(id);

  if ((localWriteVersions.get(id) ?? 0) !== writeVersion) {
    // Preserve cached local edits. An empty preview cache has no edits to protect
    // and must receive the restricted payload for the page to finish loading.
    const kept = (readOnly ? store.readOnlyDossiers : store.fullDossiers).get(id);
    if (kept && kept.access === dossierFull.access) return kept;
  }

  // The server strips the dossier as soon as the cap only has read access, even
  // when it was not asked to, so the payload decides where it is cached.
  if (dossierFull.access === "lecture" || readOnly) {
    // Never through `setDossierFull`: a stripped dossier must not reach
    // `fullDossiers`, nor overwrite the summary the dossier list is built from.
    store.readOnlyDossiers.set(id, dossierFull);
    if (dossierFull.access === "lecture") {
      editedSnapshots.delete(id);
      store.fullDossiers.delete(id);
      if (store.dossierSummaries.get(id)?.access !== "lecture") store.dossierSummaries.delete(id);
      if (!dossierFull.notificationSnapshot) store.notificationByDossier.delete(id);
    }
  } else {
    editedSnapshots.delete(id);
    if (dossierFull.access === "complet") dossierFull = deadline.reconcile(dossierFull);
    setDossierFull(dossierFull);
  }
  registerReviewSnapshot(dossierFull);
  if (dossierFull.notificationSnapshot)
    store.notificationByDossier.set(id, formatNotification(dossierFull.notificationSnapshot));

  return dossierFull;
}

export async function especesImpacteesFromFichierOdsArrayBuffer(
  fichierArrayBuffer: ArrayBuffer,
): Promise<ResultatImportFichierEspeces> {
  const especesProtegees = loadEspecesProtegeesList();
  const actMetTrans = loadActivitesMethodesMoyensDePoursuite();

  const { espèceByCD_REF: especeByCD_REF } = await especesProtegees;
  const referentiel = await actMetTrans;

  return parseFichierEspecesImpactees(fichierArrayBuffer, especeByCD_REF, referentiel);
}
