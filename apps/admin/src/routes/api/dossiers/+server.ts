import { withAdminWriteAccess } from "#lib/server/writeAccess.ts";
import { dispatchArrivalEmailsAfterCommit } from "@pitchou/server/dossierNotificationEmails.ts";
import { error, json } from "@sveltejs/kit";
import { phases } from "@pitchou/common/phases.ts";
import { departementNameByCode } from "@pitchou/common/departements.ts";
import { createDossierFromAdmin } from "@pitchou/server/database/dossier_admin.ts";
import { deleteFichiersWithoutOtherReferences } from "@pitchou/server/database/fichier.ts";
import { registerUploadedFichier } from "@pitchou/server/database/fichier_upload.ts";
import {
  listDossiersForAdmin,
  type ListAdminDossiersOptions,
} from "@pitchou/server/database/dossier_admin_list.ts";
import { UploadedFichierError } from "@pitchou/server/upload.ts";
import { throwHttpErrorForAdminDossier } from "#lib/server/dossierValidation.ts";
import { throwUploadedFichierHttpError } from "#lib/server/uploadedFichier.ts";
import type { DossierPhase } from "@pitchou/types/API_Pitchou.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";
import type { GroupeInstructeursId } from "@pitchou/types/database/public/GroupeInstructeurs.ts";
import type { RequestHandler } from "./$types";
import { WITHOUT_VALUE_FILTER } from "#lib/actions/adminDossierTypes.ts";
import { parseDossierCreationUpload } from "./dossierCreationUpload.ts";

function parsePhaseFilter(value: string | null): DossierPhase | undefined {
  if (!value) return undefined;
  if (!phases.has(value as DossierPhase)) error(400, `Phase inconnue : '${value}'.`);
  return value as DossierPhase;
}

function parseSourceFilter(value: string | null): ListAdminDossiersOptions["source"] {
  if (!value) return undefined;
  if (value !== "pitchou" && value !== "dn" && value !== "onagre" && value !== "unknown")
    error(400, `Source inconnue : '${value}'.`);
  return value;
}

const UUID_PATTERN = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu;

function parsePrimaryDepartmentFilter(
  value: string | null,
): ListAdminDossiersOptions["primaryDepartment"] {
  if (!value) return undefined;
  if (value === WITHOUT_VALUE_FILTER) return null;
  if (!departementNameByCode.has(value)) error(400, `Département inconnu : '${value}'.`);
  return value;
}

function parseGroupeFilter(value: string | null): ListAdminDossiersOptions["groupe"] {
  if (!value) return undefined;
  if (value === WITHOUT_VALUE_FILTER) return null;
  if (!UUID_PATTERN.test(value)) error(400, `Groupe instructeur invalide : '${value}'.`);
  return value as GroupeInstructeursId;
}

function parseSort(value: string | null): ListAdminDossiersOptions["sort"] {
  if (!value) return undefined;
  if (value !== "depot_date" && value !== "name" && value !== "phase")
    error(400, `Tri inconnu : '${value}'.`);
  return value;
}

function parseOrder(value: string | null): ListAdminDossiersOptions["order"] {
  if (!value) return undefined;
  if (value !== "asc" && value !== "desc") error(400, `Ordre inconnu : '${value}'.`);
  return value;
}

export const GET: RequestHandler = async ({ url }) => {
  const params = url.searchParams;
  const { dossiers, total } = await listDossiersForAdmin({
    page: Number(params.get("page")) || 1,
    pageSize: Number(params.get("pageSize")) || 50,
    search: params.get("search") ?? undefined,
    phase: parsePhaseFilter(params.get("phase")),
    source: parseSourceFilter(params.get("source")),
    primaryDepartment: parsePrimaryDepartmentFilter(params.get("primaryDepartment")),
    groupe: parseGroupeFilter(params.get("groupe")),
    sort: parseSort(params.get("sort")),
    order: parseOrder(params.get("order")),
  });
  return json({ dossiers, total });
};

export const POST: RequestHandler = async ({ request, locals }) => {
  const { creation, species, attachments } = await parseDossierCreationUpload(request);
  let storedSpeciesId: FileId | undefined;
  const storedAttachmentIds: FileId[] = [];
  try {
    const { id } = await withAdminWriteAccess(
      locals,
      "admin:dossiers:create",
      async (trx, actor) => {
        if (species) {
          const stored = await registerUploadedFichier(species, trx, {
            mediaType: species.media_type,
          });
          storedSpeciesId = stored.id;
        }
        for (const attachment of attachments) {
          const stored = await registerUploadedFichier(attachment, trx);
          if (!stored.id) throw new Error("Le fichier joint n'a pas pu être enregistré.");
          storedAttachmentIds.push(stored.id);
        }
        const created = await createDossierFromAdmin(creation, actor.email, trx);
        if (storedSpeciesId)
          await trx("dossier")
            .where({ id: created.id })
            .update({ especes_impactees: storedSpeciesId });
        if (storedAttachmentIds.length > 0)
          await trx("edge_dossier__fichier_pieces_jointes_petitionnaire").insert(
            storedAttachmentIds.map((fichier) => ({ dossier: created.id, fichier })),
          );
        return created;
      },
    );
    await dispatchArrivalEmailsAfterCommit(id);
    return json({ id }, { status: 201 });
  } catch (caught) {
    if (storedSpeciesId || storedAttachmentIds.length > 0) {
      await deleteFichiersWithoutOtherReferences([
        ...(storedSpeciesId ? [storedSpeciesId] : []),
        ...storedAttachmentIds,
      ]).catch(() => {});
    }
    if (caught instanceof UploadedFichierError) throwUploadedFichierHttpError(caught);
    throwHttpErrorForAdminDossier(caught);
  }
};
