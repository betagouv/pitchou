import { json, error } from "@sveltejs/kit";
import { listDossierAssignments, saveDossierAssignment } from "@pitchou/server/administration.ts";
import { readJsonObject } from "#lib/server/requestValidation.ts";
import { saveAdministration } from "#lib/server/administration.ts";
import { withAdminWriteAccess } from "#lib/server/writeAccess.ts";
import { parseDossierId } from "#lib/server/dossierValidation.ts";
import { parseAccessLevel } from "@pitchou/common/groupRouting.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params }) =>
  json(await saveAdministration(() => listDossierAssignments(parseDossierId(params.dossierId))));
export const POST: RequestHandler = async ({ params, request, locals }) => {
  const { groupId, mode, accessLevel } = await readJsonObject(request);
  if (
    typeof groupId !== "string" ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(groupId) ||
    (mode !== "auto" && mode !== "include" && mode !== "exclude")
  )
    error(400, "Affectation invalide");
  return json(
    await saveAdministration(() => {
      const dossierId = parseDossierId(params.dossierId);
      const level = parseAccessLevel(accessLevel);
      return withAdminWriteAccess(locals, "groups:manage", (trx, actor) =>
        saveDossierAssignment(actor.id, dossierId, groupId, mode, level, trx),
      );
    }),
  );
};
