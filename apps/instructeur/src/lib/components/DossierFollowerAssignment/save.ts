import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { store } from "#lib/state/store.svelte.ts";
import { queueDossierFollowUpdate } from "#lib/dossier/suiviDossier.ts";
import { applyGroupAssignment } from "#lib/shared/main.ts";
import { forgetLastDossiersPages } from "../ListDossiers/requests.svelte.ts";
import type {
  DossierAssignment,
  DossierAssignmentUpdate,
  PitchouInstructeurCapabilities,
} from "@pitchou/types/capabilities.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

export async function saveAssignment(
  dossierId: DossierId,
  save: PitchouInstructeurCapabilities["updateDossierFollowers"],
  assignment: DossierAssignment,
  update: DossierAssignmentUpdate,
) {
  const { groups, personneEmails } = update;
  if (
    groups &&
    assignment.groups.some((group) => group.assigned && !groups.includes(group.id)) &&
    document.querySelector(`[data-comment-draft="${dossierId}"]`) &&
    !window.confirm(
      "Si vous perdez l’accès à l’instruction de ce dossier, votre commentaire non enregistré sera perdu. Continuer ?",
    )
  )
    return false;

  let saved = false;
  const capabilities = store.capabilities;
  await queueDossierFollowUpdate(dossierId, async () => {
    const request = save(dossierId, update);
    if (groups) {
      if (!(await applyGroupAssignment(request))) return;
    } else await request;
    if (capabilities !== store.capabilities) return;
    if (groups) forgetLastDossiersPages();

    if (personneEmails) {
      const followRelations = store.followRelations ?? new SvelteMap();
      for (const { email } of assignment.followers) {
        const followedDossierIds = followRelations.get(email) ?? new SvelteSet();
        if (personneEmails.includes(email)) followedDossierIds.add(dossierId);
        else followedDossierIds.delete(dossierId);
        followRelations.set(email, followedDossierIds);
      }
      store.followRelations = followRelations;
    }
    saved = true;
  });
  return saved && capabilities === store.capabilities;
}
