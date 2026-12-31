import { invalidate, invalidateAll } from "$app/navigation";
import { page } from "$app/state";
import { derived, writable } from "svelte/store";
import { groupRevision } from "#lib/groupRevision.ts";
import { createSuccessRedirect, waitForNavigation } from "#lib/successRedirect.ts";

// Cards load separately from the server-rendered counts and also show group assignments.
const dossierRevision = writable(0);
export const dossierListRevision = derived(
  [groupRevision, dossierRevision],
  ([groups, dossiers]) => groups + dossiers,
);

function refreshDossierLists() {
  dossierRevision.update((revision) => revision + 1);
}

export function createDossierRedirect() {
  return createSuccessRedirect("admin:dossiers", refreshDossierLists);
}

// Reviewing an activity label can change assignments across many dossiers at once.
export async function refreshAfterDossierEdit(dossierId?: number) {
  // The destination may still be loading data from before the edit.
  await waitForNavigation();
  // The current dossier also needs its assignments and effective access reloaded.
  if (dossierId !== undefined && Number(page.params.dossierId) === dossierId)
    return invalidateAll();
  refreshDossierLists();
  await invalidate("admin:dossiers", true);
}
