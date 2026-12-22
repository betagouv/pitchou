import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { store } from "#lib/state/store.svelte.ts";
import { loadNotificationByDossierForCurrentInstructeur } from "#lib/shared/main.ts";

import type Dossier from "@pitchou/types/database/public/Dossier.ts";
import type Personne from "@pitchou/types/database/public/Personne.ts";

const pendingUpdates = new Map<Dossier["id"], Promise<void>>();
const pendingReads = new Map<Dossier["id"], { stale: boolean }>();

export async function loadRelationSuivi(dossierId: Dossier["id"]) {
  const capabilities = store.capabilities;
  if (!capabilities.listFollowRelations) return;
  const read = { stale: false };
  pendingReads.set(dossierId, read);
  const current = () => capabilities === store.capabilities && pendingReads.get(dossierId) === read;
  try {
    while (current()) {
      const pending = pendingUpdates.get(dossierId);
      if (pending) {
        // The caller handles save errors. Read the server state even after a failure.
        await pending.catch(() => {});
        continue;
      }

      read.stale = false;
      const rows = await capabilities.listFollowRelations(dossierId);
      if (!current()) return;
      if (read.stale) continue;

      const relations = store.followRelations ?? new SvelteMap();
      for (const ids of relations.values()) ids.delete(dossierId);
      for (const { personneEmail, followedDossierIds } of rows) {
        if (!personneEmail || !followedDossierIds.includes(dossierId)) continue;
        const ids = relations.get(personneEmail) ?? new SvelteSet();
        ids.add(dossierId);
        relations.set(personneEmail, ids);
      }
      store.followRelations = relations;
      return;
    }
  } finally {
    if (pendingReads.get(dossierId) === read) pendingReads.delete(dossierId);
  }
}

export function queueDossierFollowUpdate(
  dossierId: Dossier["id"],
  update: () => Promise<void>,
): Promise<void> {
  // Invalidate even if this save finishes before the earlier request returns.
  const read = pendingReads.get(dossierId);
  if (read) read.stale = true;
  const previousUpdate = pendingUpdates.get(dossierId) ?? Promise.resolve();
  const queuedUpdate = previousUpdate.then(update, update);
  pendingUpdates.set(dossierId, queuedUpdate);

  return queuedUpdate.finally(() => {
    if (pendingUpdates.get(dossierId) === queuedUpdate) pendingUpdates.delete(dossierId);
  });
}

// Notification requests have their own queue and need not delay follower reads.
async function refreshFollowNotifications(dossierId: Dossier["id"]) {
  try {
    await loadNotificationByDossierForCurrentInstructeur(dossierId);
  } catch (error) {
    console.warn("Failed to reload dossier notifications", error);
  }
}

export function instructeurFollowsDossier(
  instructeurEmail: NonNullable<Personne["email"]>,
  dossierId: Dossier["id"],
) {
  const updateFollowRelation = store.capabilities.updateFollowRelation;

  if (!updateFollowRelation) {
    throw new Error(`Pas les droits suffisants pour modifier une relation de suivi`);
  }

  return queueDossierFollowUpdate(dossierId, async () => {
    const relationsSuivi = store.followRelations || new SvelteMap();
    const dossiersSuivisParInstructeur = relationsSuivi.get(instructeurEmail) || new SvelteSet();
    const alreadyFollowed = dossiersSuivisParInstructeur.has(dossierId);
    dossiersSuivisParInstructeur.add(dossierId);
    relationsSuivi.set(instructeurEmail, dossiersSuivisParInstructeur);
    store.followRelations = relationsSuivi;

    try {
      await updateFollowRelation("suivre", instructeurEmail, dossierId);
    } catch (error) {
      if (!alreadyFollowed) dossiersSuivisParInstructeur.delete(dossierId);
      throw error;
    }
  }).then(() => refreshFollowNotifications(dossierId));
}

export function instructeurLeavesDossier(
  instructeurEmail: NonNullable<Personne["email"]>,
  dossierId: Dossier["id"],
) {
  const updateFollowRelation = store.capabilities.updateFollowRelation;

  if (!updateFollowRelation) {
    throw new Error(`Pas les droits suffisants pour modifier une relation de suivi`);
  }

  return queueDossierFollowUpdate(dossierId, async () => {
    const relationsSuivi = store.followRelations || new SvelteMap();
    const dossiersSuivisParInstructeur = relationsSuivi.get(instructeurEmail) || new SvelteSet();
    const alreadyFollowed = dossiersSuivisParInstructeur.has(dossierId);
    dossiersSuivisParInstructeur.delete(dossierId);
    relationsSuivi.set(instructeurEmail, dossiersSuivisParInstructeur);
    store.followRelations = relationsSuivi;

    try {
      await updateFollowRelation("laisser", instructeurEmail, dossierId);
    } catch (error) {
      if (alreadyFollowed) dossiersSuivisParInstructeur.add(dossierId);
      throw error;
    }
  }).then(() => refreshFollowNotifications(dossierId));
}
