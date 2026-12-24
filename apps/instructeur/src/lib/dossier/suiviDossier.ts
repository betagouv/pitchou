import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { store } from "#lib/state/store.svelte.ts";
import { loadNotificationByDossierForCurrentInstructeur } from "#lib/shared/main.ts";

import type Dossier from "@pitchou/types/database/public/Dossier.ts";
import type Personne from "@pitchou/types/database/public/Personne.ts";

function createFollowSession() {
  return {
    capabilities: store.capabilities,
    pendingUpdates: new Map<Dossier["id"], Promise<void>>(),
    pendingReads: new Map<Dossier["id"], { stale: boolean }>(),
  };
}

let session = createFollowSession();

function followSession() {
  if (session.capabilities !== store.capabilities) session = createFollowSession();
  return session;
}

export async function loadRelationSuivi(dossierId: Dossier["id"]) {
  const { capabilities, pendingUpdates, pendingReads } = followSession();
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
  onSaved?: () => Promise<void>,
): Promise<void> {
  const { capabilities, pendingUpdates, pendingReads } = followSession();
  // Invalidate even if this save finishes before the earlier request returns.
  const read = pendingReads.get(dossierId);
  if (read) read.stale = true;
  const previousUpdate = pendingUpdates.get(dossierId) ?? Promise.resolve();
  const run = () => {
    if (capabilities === store.capabilities) return update();
  };
  const queuedUpdate = previousUpdate.then(run, run);
  pendingUpdates.set(dossierId, queuedUpdate);

  const saved = queuedUpdate.finally(() => {
    if (pendingUpdates.get(dossierId) === queuedUpdate) pendingUpdates.delete(dossierId);
  });
  // Refresh outside the queue so a slow notification read cannot delay the next edit.
  return saved.then(() => {
    if (capabilities === store.capabilities) return onSaved?.();
  });
}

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
  return updatePersonalFollow(instructeurEmail, dossierId, "suivre");
}

export function instructeurLeavesDossier(
  instructeurEmail: NonNullable<Personne["email"]>,
  dossierId: Dossier["id"],
) {
  return updatePersonalFollow(instructeurEmail, dossierId, "laisser");
}

function updatePersonalFollow(
  email: string,
  dossierId: Dossier["id"],
  action: "suivre" | "laisser",
) {
  const capabilities = store.capabilities;
  const update = capabilities.updateFollowRelation;
  if (!update) throw new Error("Pas les droits suffisants pour modifier une relation de suivi");

  return queueDossierFollowUpdate(
    dossierId,
    async () => {
      const relations = store.followRelations ?? new SvelteMap();
      const ids = relations.get(email) ?? new SvelteSet();
      const wasFollowing = ids.has(dossierId);
      if (action === "suivre") ids.add(dossierId);
      else ids.delete(dossierId);
      relations.set(email, ids);
      store.followRelations = relations;

      try {
        await update(action, email, dossierId);
      } catch (error) {
        if (capabilities === store.capabilities) {
          if (wasFollowing) ids.add(dossierId);
          else ids.delete(dossierId);
        }
        throw error;
      }
    },
    () => refreshFollowNotifications(dossierId),
  );
}
