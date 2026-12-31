import { derived, writable } from "svelte/store";
import { groupRevision } from "#lib/groupRevision.ts";
import { createSuccessRedirect } from "#lib/successRedirect.ts";

// Cards load separately from the server-rendered counts and also show group assignments.
const dossierRevision = writable(0);
export const dossierListRevision = derived(
  [groupRevision, dossierRevision],
  ([groups, dossiers]) => groups + dossiers,
);

export function createDossierRedirect() {
  return createSuccessRedirect("admin:dossiers", () => {
    dossierRevision.update((revision) => revision + 1);
  });
}
