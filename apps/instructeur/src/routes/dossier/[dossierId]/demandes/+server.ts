import { error, json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { requireUserId } from "#lib/server/auth.ts";
import { getDossierWorkspace } from "@pitchou/server/database/dossierDemandes.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

export const GET: RequestHandler = async ({ params, locals }) => {
  const id = Number(params.dossierId) as DossierId;
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) error(400, "Demande invalide");
  const workspace = await getDossierWorkspace(id, requireUserId(locals));
  if (!workspace) error(403, "Dossier inaccessible");
  return json(workspace);
};
