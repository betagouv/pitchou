import { error, json } from "@sveltejs/kit";
import { optionalDossierId } from "#lib/server/dossierListRequest.ts";
import type { RequestHandler } from "./$types";
import { requireUserId, requireDossierAccessLevel, lockDossierAccess } from "#lib/server/auth.ts";
import { readJsonObject, rejectUnknownProperties } from "#lib/server/requestValidation.ts";
import {
  getNotificationsForUser,
  updateNotificationDossier,
} from "@pitchou/server/database/notification.ts";
import { directDatabaseConnection } from "@pitchou/server/database.ts";
import { personneFollowsDossier } from "@pitchou/server/database/relation_suivi.ts";
import type { NotificationUpdate } from "@pitchou/types/notification.ts";

const notificationUpdateProperties = new Set([
  "dossier",
  "arrival",
  "arrivalAt",
  "followRevision",
  "revisions",
]);

function parseNotificationUpdate(value: Record<string, unknown>): NotificationUpdate {
  rejectUnknownProperties(value, notificationUpdateProperties);

  if (typeof value.dossier !== "number" || !Number.isInteger(value.dossier)) {
    error(400, `La propriété 'dossier' doit être un nombre entier.`);
  }
  if (value.arrival !== undefined && value.arrival !== true) {
    error(400, "La propriété 'arrival' doit valoir true.");
  }
  if (
    value.arrivalAt !== undefined &&
    (!value.arrival ||
      typeof value.arrivalAt !== "string" ||
      !Number.isFinite(Date.parse(value.arrivalAt)) ||
      new Date(value.arrivalAt).toISOString() !== value.arrivalAt)
  ) {
    error(400, "Date d’arrivée invalide.");
  }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
  if (
    value.followRevision !== undefined &&
    (typeof value.followRevision !== "string" || !uuid.test(value.followRevision))
  ) {
    error(400, "Révision de suivi invalide.");
  }
  if (
    value.revisions !== undefined &&
    (!Array.isArray(value.revisions) ||
      value.revisions.length > 1000 ||
      !value.revisions.every((id) => typeof id === "string" && uuid.test(id)))
  ) {
    error(400, "Révisions de champs invalides.");
  }
  if (
    !value.arrival &&
    !value.followRevision &&
    !(Array.isArray(value.revisions) && value.revisions.length > 0)
  ) {
    error(400, "Aucune notification à valider.");
  }
  return value as NotificationUpdate;
}

export const GET: RequestHandler = async ({ locals, url }) => {
  const userId = requireUserId(locals);
  return json(
    await getNotificationsForUser(
      userId,
      directDatabaseConnection,
      optionalDossierId(url.searchParams),
    ),
  );
};

export const POST: RequestHandler = async ({ request, locals }) => {
  const userId = requireUserId(locals);
  const notification = parseNotificationUpdate(await readJsonObject(request));
  // The update upserts, so an unchecked dossier id would create a notification
  // row for a dossier the userId cannot reach.
  const updated = await directDatabaseConnection.transaction(async (transaction) => {
    await lockDossierAccess(transaction);
    const { access } = await requireDossierAccessLevel(notification.dossier, userId, transaction);
    if (
      access === "lecture" &&
      !(await personneFollowsDossier(userId, notification.dossier, transaction))
    )
      error(403, "Suivez ce dossier pour gérer vos notifications en lecture restreinte.");
    return updateNotificationDossier(userId, notification, transaction);
  });
  return json(updated);
};
