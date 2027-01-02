import { hasChangedValues } from "@pitchou/server/database/changedValues.ts";
import { error } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { withUploadTransaction } from "@pitchou/server/database/fichier_upload.ts";
import { assertDistinctUploads } from "@pitchou/server/upload.ts";
import { requireUserId, requireDossierWriteAccess } from "#lib/server/auth.ts";
import { readJsonObject, rejectUnknownProperties } from "#lib/server/requestValidation.ts";
import {
  parseUploadedFichier,
  throwUploadedFichierHttpError,
} from "#lib/server/uploadedFichier.ts";
import {
  addOrUpdateAvisExpert,
  addOrUpdateAvisExpertWithFichiers,
  getDossierIdFromAvisExpert,
} from "@pitchou/server/database/avis_expert.ts";
import { logDossierActions } from "@pitchou/server/database/action_dossier.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import type { AvisExpertId } from "@pitchou/types/database/public/AvisExpert.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

const avisExpertProperties = new Set([
  "dossier",
  "id",
  "expert",
  "avis",
  "saisine_date",
  "avis_date",
  "saisine_fichier_upload",
  "avis_fichier_upload",
]);

function parseOptionalDate(
  body: Record<string, unknown>,
  property: "saisine_date" | "avis_date",
): Date | undefined {
  const rawDate = body[property];
  if (rawDate === undefined || rawDate === null) return undefined;
  if (typeof rawDate !== "string" || Number.isNaN(Date.parse(rawDate))) {
    error(400, `Le champ '${property}' doit être une date valide.`);
  }
  return new Date(rawDate);
}

function parseOptionalString(body: Record<string, unknown>, property: string): string | undefined {
  const value = body[property];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    error(400, `Champ '${property}' invalide.`);
  }
  return value;
}

export const POST: RequestHandler = async ({ request, locals }) => {
  const userId = requireUserId(locals);
  const body = await readJsonObject(request);
  rejectUnknownProperties(body, avisExpertProperties);

  if (typeof body.dossier !== "number" || !Number.isInteger(body.dossier)) {
    error(400, `Champ 'dossier' invalide.`);
  }
  const dossierId = body.dossier as DossierId;
  const id = parseOptionalString(body, "id");
  const expert = parseOptionalString(body, "expert");
  const avis = parseOptionalString(body, "avis");
  const dateSaisine = parseOptionalDate(body, "saisine_date");
  const dateAvis = parseOptionalDate(body, "avis_date");
  const fichierSaisine = parseUploadedFichier(
    body.saisine_fichier_upload,
    "saisine_fichier_upload",
  );
  const fichierAvis = parseUploadedFichier(body.avis_fichier_upload, "avis_fichier_upload");

  const baseAvisExpert = {
    dossier: dossierId,
    expert,
    avis,
    avis_date: dateAvis,
    saisine_date: dateSaisine,
  };
  const avisExpert = id ? { ...baseAvisExpert, id: id as AvisExpertId } : baseAvisExpert;

  await withUploadTransaction(async (transaction) => {
    await requireDossierWriteAccess(dossierId, userId, transaction);
    if (id && (await getDossierIdFromAvisExpert(id as AvisExpertId, transaction)) !== dossierId) {
      error(403, "L'avis d'expert n'appartient pas au dossier");
    }
    const current = id
      ? await transaction("avis_expert").where({ id }).forUpdate().first()
      : undefined;
    if (fichierAvis || fichierSaisine) {
      try {
        assertDistinctUploads([fichierSaisine, fichierAvis]);
        const scope = { app: "instructeur", userId, dossier: dossierId } as const;
        await addOrUpdateAvisExpertWithFichiers(
          avisExpert,
          fichierSaisine && { ...fichierSaisine, scope },
          fichierAvis && { ...fichierAvis, scope },
          transaction,
        );
      } catch (err) {
        throwUploadedFichierHttpError(err);
      }
      await logDossierActions(
        importedAvisActions(userId, dossierId, expert, avis, !!fichierSaisine, !!fichierAvis),
        transaction,
      );
    } else {
      await addOrUpdateAvisExpert(avisExpert, transaction);
      if (id || hasChangedValues(current, avisExpert)) {
        await logDossierActions(
          [
            {
              dossier: dossierId,
              type: id ? "avis_modifie" : "avis_importe",
              data: {
                expert: expert ?? null,
                avis: avis ?? null,
                email_notification: hasChangedValues(current, avisExpert),
              },
              author_personne: userId,
            },
          ],
          transaction,
        );
      }
    }
  });

  return new Response(null, { status: 204 });
};

function importedAvisActions(
  userId: UserId,
  authorizedDossierId: DossierId,
  expert: string | undefined,
  avis: string | undefined,
  fichierSaisine: boolean,
  fichierAvis: boolean,
) {
  return [
    ...(fichierSaisine
      ? [
          {
            dossier: authorizedDossierId,
            type: "saisine_importee",
            data: { expert: expert ?? null },
            author_personne: userId,
          },
        ]
      : []),
    ...(fichierAvis
      ? [
          {
            dossier: authorizedDossierId,
            type: "avis_importe",
            data: { avis: avis ?? null },
            author_personne: userId,
          },
        ]
      : []),
  ];
}
