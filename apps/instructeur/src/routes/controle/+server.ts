import { hasChangedValues } from "@pitchou/server/database/changedValues.ts";
import { error, isHttpError, json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { requireUserId, requireDossierAccess, lockDossierAccess } from "#lib/server/auth.ts";
import { readJsonObject, rejectUnknownProperties } from "#lib/server/requestValidation.ts";
import { createTransaction } from "@pitchou/server/database.ts";
import {
  addControles,
  updateControle,
  getControles,
  getDossierIdFromControle,
} from "@pitchou/server/database/controle.ts";
import { getDossierIdFromPrescription } from "@pitchou/server/database/prescription.ts";
import { logDossierActions } from "@pitchou/server/database/action_dossier.ts";
import type { Knex } from "knex";
import type { ActionDossierInitializer } from "@pitchou/types/database/public/ActionDossier.ts";
import type Controle from "@pitchou/types/database/public/Controle.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { UserId as PersonneId } from "@pitchou/types/permissions.ts";

const controleProperties = new Set([
  "id",
  "prescription",
  "controle_date",
  "result",
  "comment",
  "post_controle_action_type",
  "post_controle_action_date",
  "next_due_date",
]);

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function parseControle(value: Record<string, unknown>): Partial<Controle> {
  rejectUnknownProperties(value, controleProperties);

  for (const property of ["id", "prescription"] as const) {
    if (
      value[property] !== undefined &&
      (typeof value[property] !== "string" || !uuidPattern.test(value[property]))
    ) {
      error(400, `La propriété '${property}' doit être un UUID valide.`);
    }
  }
  if (!value.id && !value.prescription) {
    error(400, `Un contrôle doit avoir un identifiant ou référencer une prescription.`);
  }

  for (const property of ["result", "comment", "post_controle_action_type"] as const) {
    if (
      value[property] !== undefined &&
      value[property] !== null &&
      typeof value[property] !== "string"
    ) {
      error(400, `La propriété '${property}' doit être une chaîne ou null.`);
    }
  }

  for (const property of ["controle_date", "post_controle_action_date", "next_due_date"] as const) {
    const rawDate = value[property];
    if (rawDate === undefined || rawDate === null) continue;
    if (typeof rawDate !== "string" || Number.isNaN(Date.parse(rawDate))) {
      error(400, `La propriété '${property}' doit être une date valide ou null.`);
    }
    value[property] = new Date(rawDate);
  }

  return value as Partial<Controle>;
}

/**
 * A prescription comes back into conformity when a compliant contrôle follows at
 * least one that was not. Derived from the stored contrôles rather than from what
 * the browser believes it displays.
 */
async function backToConformity(
  controle: Partial<Controle>,
  databaseConnection: Knex.Transaction | Knex,
): Promise<boolean> {
  if (controle.result !== "Conforme" || !controle.prescription) return false;
  const controles = await getControles([controle.prescription], databaseConnection);
  return controles.some(({ id, result }) => id !== controle.id && result !== "Conforme");
}

async function controleActions(
  controle: Partial<Controle>,
  dossier: DossierId,
  author: PersonneId | null,
  modification: boolean,
  databaseConnection: Knex.Transaction | Knex,
): Promise<ActionDossierInitializer[]> {
  const actions: ActionDossierInitializer[] = [
    {
      dossier,
      type: modification ? "controle_modifie" : "controle_ajoute",
      data: { result: controle.result ?? null },
      author_personne: author,
    },
  ];
  if (await backToConformity(controle, databaseConnection)) {
    actions.push({
      dossier,
      type: "controle_retour_conformite",
      data: { prescription: controle.prescription ?? null },
      author_personne: author,
    });
  }
  return actions;
}

export const POST: RequestHandler = async ({ request, locals }) => {
  const userId = requireUserId(locals);
  const controleData = parseControle(await readJsonObject(request));

  const modification = !!controleData.id;
  const transaction = await createTransaction();
  try {
    await lockDossierAccess(transaction);
    const sourceDossierId = controleData.id
      ? await requireDossierAccess(
          await getDossierIdFromControle(controleData.id, transaction),
          userId,
          transaction,
        )
      : undefined;
    let dossierId = sourceDossierId;
    if (controleData.prescription) {
      dossierId = await requireDossierAccess(
        await getDossierIdFromPrescription(controleData.prescription, transaction),
        userId,
        transaction,
      );
    }
    const current = modification
      ? await transaction("controle").where({ id: controleData.id }).forUpdate().first()
      : undefined;
    const controleId = modification
      ? await updateControle(controleData, transaction)
      : await addControles(controleData, transaction);
    if (dossierId) {
      const transferred = sourceDossierId !== undefined && sourceDossierId !== dossierId;
      const actions: ActionDossierInitializer[] = (
        await controleActions(controleData, dossierId, userId, modification, transaction)
      ).map((action) => ({
        ...action,
        data: {
          ...(action.data as object),
          ...(transferred && action.type === "controle_modifie" && { transferred: true }),
          email_notification: hasChangedValues(current, controleData),
        },
      }));
      if (transferred) {
        actions.unshift({
          dossier: sourceDossierId,
          type: "controle_transfere",
          author_personne: userId,
        });
      }
      await logDossierActions(actions, transaction);
    }
    await transaction.commit();
    return json(controleId);
  } catch (err) {
    if (!transaction.isCompleted()) {
      await transaction.rollback();
    }
    if (isHttpError(err)) throw err;
    error(500, `Erreur lors de l'ajout/modification de contrôle. ${err}`);
  }
};
