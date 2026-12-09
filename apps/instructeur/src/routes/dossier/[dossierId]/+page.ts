import { error } from "@sveltejs/kit";
import type { PageLoad } from "./$types";
import { RequestError } from "#lib/shared/http.ts";
import { getDossierFull } from "#lib/dossier/dossier.ts";
import {
  loadNotificationByDossierForCurrentInstructeur,
  loadRelationSuivi,
} from "#lib/shared/main.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import { requireDossierAccess } from "#lib/requireDossierAccess.ts";

export const load: PageLoad = async ({ params, parent, url }) => {
  const dossierId = Number(params.dossierId);
  if (!Number.isFinite(dossierId)) {
    error(400, "dossierId invalide");
  }
  const id = dossierId as DossierId;

  await parent();
  requireDossierAccess();

  loadNotificationByDossierForCurrentInstructeur();

  // Reading the parameter here is what makes SvelteKit re-run this load when the
  // mode changes — and the mode decides which payload the server sends.
  const readOnly = url.searchParams.get("lecture") === "1";

  try {
    await Promise.all([getDossierFull(id, { readOnly }), loadRelationSuivi()]);
  } catch (failure) {
    if (failure instanceof RequestError && [401, 403, 404].includes(failure.status))
      error(failure.status, "Ce dossier n’est pas accessible.");
    throw failure;
  }

  return { dossierId: id, readOnly, fullWidth: true };
};
