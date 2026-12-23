import { error, isHttpError } from "@sveltejs/kit";
import { isCalendarDate } from "@pitchou/common/calendarDate.ts";
import type { RequestHandler } from "./$types";
import { directDatabaseConnection } from "@pitchou/server/database.ts";
import { requireUserId, requireDossierAccess, lockDossierAccess } from "#lib/server/auth.ts";
import { addPrescriptionsEtControles } from "@pitchou/server/database/prescription.ts";
import { getDossierIdFromDecisionAdministrative } from "@pitchou/server/database/decision_administrative.ts";
import { logDossierActions } from "@pitchou/server/database/action_dossier.ts";
import { getUserById } from "@pitchou/server/database/personne.ts";
import type { ActionDossierInitializer } from "@pitchou/types/database/public/ActionDossier.ts";
import type { PrescriptionWithNewControles } from "@pitchou/types/API_Pitchou.ts";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const datePattern =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/u;

function isText(value: unknown): value is string {
  return typeof value === "string" && !value.includes("\0");
}

function isShortText(value: unknown): boolean {
  // PostgreSQL varchar(255) counts Unicode characters, including line breaks.
  return isText(value) && /^.{0,255}$/su.test(value);
}

function isDate(value: unknown): boolean {
  return (
    typeof value === "string" &&
    datePattern.test(value) &&
    !value.startsWith("0000-") &&
    isCalendarDate(value.slice(0, 10)) &&
    Number.isFinite(Date.parse(value))
  );
}

function isQuantity(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2147483647;
}

const controleFields = {
  controle_date: isDate,
  result: isShortText,
  comment: isText,
  post_controle_action_type: isShortText,
  post_controle_action_date: isDate,
  next_due_date: isDate,
};

const prescriptionFields = {
  decision_administrative: (value: unknown) => typeof value === "string" && uuidPattern.test(value),
  article_number: isShortText,
  description: isText,
  due_date: isDate,
  avoided_surface: isQuantity,
  compensated_surface: isQuantity,
  avoided_nids: isQuantity,
  compensated_nids: isQuantity,
  avoided_individus: isQuantity,
  compensated_individus: isQuantity,
  controles: (value: unknown) =>
    Array.isArray(value) && value.every((row: unknown) => isValidRow(row, controleFields)),
};

// The insert receives these objects directly. Only accept columns owned by the importer.
function isValidRow(
  value: unknown,
  fields: Record<string, (value: unknown) => boolean>,
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([key, cell]) => Object.hasOwn(fields, key) && (cell === null || fields[key]!(cell)),
    )
  );
}

async function readBatch(request: Request): Promise<PrescriptionWithNewControles[]> {
  let data: unknown;
  try {
    data = await request.json();
  } catch {
    error(400, "Corps JSON invalide.");
  }
  if (
    !Array.isArray(data) ||
    !data.every(
      (row: unknown) => isValidRow(row, prescriptionFields) && row.decision_administrative != null,
    )
  ) {
    error(400, "Les données des prescriptions et des contrôles sont invalides.");
  }
  return data as PrescriptionWithNewControles[];
}

export const POST: RequestHandler = async ({ request, locals }) => {
  const userId = requireUserId(locals);
  const prescriptionData = await readBatch(request);

  try {
    await directDatabaseConnection.transaction(async (transaction) => {
      await lockDossierAccess(transaction);
      const actions: ActionDossierInitializer[] = [];
      for (const prescription of prescriptionData) {
        const dossierId = await getDossierIdFromDecisionAdministrative(
          prescription.decision_administrative,
          transaction,
        );
        const authorizedDossierId = await requireDossierAccess(dossierId, userId, transaction);
        actions.push({
          dossier: authorizedDossierId,
          type: "prescription_ajoutee",
          data: { article_number: prescription.article_number ?? null },
        });
        for (const controle of prescription.controles ?? []) {
          actions.push({
            dossier: authorizedDossierId,
            type: "controle_ajoute",
            data: { result: controle.result ?? null },
          });
        }
      }

      const author = await getUserById(userId, transaction);
      await addPrescriptionsEtControles(prescriptionData, transaction);
      await logDossierActions(
        actions.map((action) => ({ ...action, author_personne: author?.id ?? null })),
        transaction,
      );
    });
  } catch (err) {
    if (isHttpError(err)) throw err;
    error(500, "Impossible d’enregistrer les prescriptions et les contrôles.");
  }

  return new Response(null, { status: 204 });
};
