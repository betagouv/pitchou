import { hasChangedValues } from "@pitchou/server/database/changedValues.ts";
import { error, isHttpError, json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { requireUserId, requireDossierAccess, lockDossierAccess } from "#lib/server/auth.ts";
import { readJsonObject, rejectUnknownProperties } from "#lib/server/requestValidation.ts";
import { createTransaction } from "@pitchou/server/database.ts";
import {
  addPrescription,
  updatePrescription,
  getDossierIdFromPrescription,
} from "@pitchou/server/database/prescription.ts";
import { getDossierIdFromDecisionAdministrative } from "@pitchou/server/database/decision_administrative.ts";
import { logDossierActions } from "@pitchou/server/database/action_dossier.ts";
import type { ActionDossierInitializer } from "@pitchou/types/database/public/ActionDossier.ts";
import type Prescription from "@pitchou/types/database/public/Prescription.ts";

const prescriptionProperties = new Set([
  "id",
  "decision_administrative",
  "due_date",
  "article_number",
  "description",
  "avoided_surface",
  "compensated_surface",
  "avoided_nids",
  "compensated_nids",
  "avoided_individus",
  "compensated_individus",
]);

function parsePrescription(value: Record<string, unknown>): Partial<Prescription> {
  rejectUnknownProperties(value, prescriptionProperties);

  for (const property of ["id", "decision_administrative"] as const) {
    if (
      value[property] !== undefined &&
      (typeof value[property] !== "string" || !value[property])
    ) {
      error(400, `La propriété '${property}' doit être une chaîne non vide.`);
    }
  }
  if (!value.id && !value.decision_administrative) {
    error(400, `Une nouvelle prescription doit référencer une décision administrative.`);
  }

  const dueDate = value.due_date;
  if (dueDate !== undefined && dueDate !== null) {
    if (typeof dueDate !== "string" || Number.isNaN(Date.parse(dueDate))) {
      error(400, `La propriété 'due_date' doit être une date valide ou null.`);
    }
    value.due_date = new Date(dueDate);
  }

  for (const property of ["article_number", "description"] as const) {
    if (
      value[property] !== undefined &&
      value[property] !== null &&
      typeof value[property] !== "string"
    ) {
      error(400, `La propriété '${property}' doit être une chaîne ou null.`);
    }
  }
  for (const property of [
    "avoided_surface",
    "compensated_surface",
    "avoided_nids",
    "compensated_nids",
    "avoided_individus",
    "compensated_individus",
  ] as const) {
    const quantity = value[property];
    if (
      quantity !== undefined &&
      quantity !== null &&
      (typeof quantity !== "number" || !Number.isFinite(quantity))
    ) {
      error(400, `La propriété '${property}' doit être un nombre ou null.`);
    }
  }

  return value as Partial<Prescription>;
}

export const POST: RequestHandler = async ({ request, locals }) => {
  const userId = requireUserId(locals);
  const prescriptionData = parsePrescription(await readJsonObject(request));

  const modification = !!prescriptionData.id;
  const transaction = await createTransaction();
  try {
    await lockDossierAccess(transaction);
    const sourceDossierId = prescriptionData.id
      ? await requireDossierAccess(
          await getDossierIdFromPrescription(prescriptionData.id, transaction),
          userId,
          transaction,
        )
      : undefined;
    let dossierId = sourceDossierId;
    if (prescriptionData.decision_administrative) {
      dossierId = await requireDossierAccess(
        await getDossierIdFromDecisionAdministrative(
          prescriptionData.decision_administrative,
          transaction,
        ),
        userId,
        transaction,
      );
    }
    const authorizedDossierId = await requireDossierAccess(dossierId, userId, transaction);
    const current = modification
      ? await transaction("prescription").where({ id: prescriptionData.id }).forUpdate().first()
      : undefined;
    const prescriptionId = modification
      ? await updatePrescription(prescriptionData, transaction)
      : await addPrescription(prescriptionData, transaction);
    const transferred = sourceDossierId !== undefined && sourceDossierId !== authorizedDossierId;
    const actions: ActionDossierInitializer[] = [];
    if (transferred) {
      actions.push({
        dossier: sourceDossierId,
        type: "prescription_transferee",
        author_personne: userId,
      });
    }
    actions.push({
      dossier: authorizedDossierId,
      type: modification ? "prescription_modifiee" : "prescription_ajoutee",
      data: {
        ...(transferred && { transferred: true }),
        article_number: prescriptionData.article_number ?? null,
        email_notification: hasChangedValues(current, prescriptionData),
      },
      author_personne: userId,
    });
    await logDossierActions(actions, transaction);
    await transaction.commit();
    return json(prescriptionId);
  } catch (err) {
    if (!transaction.isCompleted()) {
      await transaction.rollback();
    }
    if (isHttpError(err)) throw err;
    error(500, `Erreur lors de l'ajout/modification de prescription. ${err}`);
  }
};
