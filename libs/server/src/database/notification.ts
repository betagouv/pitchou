import type { Knex } from "knex";
import { directDatabaseConnection } from "../database.ts";
import { getUserById } from "./personne.ts";
import { dossiersAccessibleToUser, dossierAccessQuery } from "./dossier/access.ts";
import { aggregateNotification } from "./notification/aggregate.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { DossierNotification, NotificationUpdate } from "@pitchou/types/notification.ts";

export async function getNotificationsForUser(
  userId: UserId,
  db: Knex.Transaction | Knex = directDatabaseConnection,
  dossierId?: DossierId | DossierId[],
): Promise<DossierNotification[]> {
  const personne = await getUserById(userId, db);
  if (!personne) throw new Error("Utilisateur inconnu");
  const accessible = db(dossierAccessQuery(userId, db).as("access"))
    .select("access.dossier")
    .where(function () {
      this.whereNot("access.access", "lecture").orWhereExists(
        db("edge_personne_follows_dossier as follow")
          .select(db.raw("1"))
          .where("follow.personne", userId)
          .where("follow.dossier", db.ref("access.dossier")),
      );
    });
  if (Array.isArray(dossierId)) accessible.whereIn("access.dossier", dossierId);
  else if (dossierId !== undefined) accessible.where("access.dossier", dossierId);
  const applicantChanges = db("action_dossier as a")
    .whereIn("a.dossier", accessible.clone())
    .where("a.author_petitionnaire", true)
    .whereRaw("a.data->>'notification' = 'true'");
  const dossiers = await accessible.clone();
  const notifications = await db("notification")
    .where("personne", personne.id)
    .whereIn("dossier", accessible.clone());
  const arrivals = await db("notification_arrival").whereIn("dossier", accessible.clone());
  const actions = await applicantChanges
    .clone()
    .select("a.*")
    .where(function () {
      this.whereRaw("COALESCE(a.data->>'notification_legacy', 'false') <> 'true'").orWhereExists(
        db("notification as legacy")
          .select(db.raw("1"))
          .where("legacy.dossier", db.ref("a.dossier"))
          .where({ "legacy.personne": personne.id, "legacy.receive_legacy_changes": true }),
      );
    })
    .whereNotExists(
      db("notification_review as r")
        .select(db.raw("1"))
        .where("r.action", db.ref("a.id"))
        .where("r.personne", personne.id),
    );
  const latestChanges = await applicantChanges
    .clone()
    .select("a.dossier")
    .max("a.created_at as detected_at")
    .groupBy("a.dossier");
  const byDossier = new Map(notifications.map((row) => [row.dossier, row]));
  const arrivalByDossier = new Map(arrivals.map((row) => [row.dossier, row.created_at]));
  const actionsByDossier = Map.groupBy(actions, (row) => row.dossier);
  const latestByDossier = new Map(latestChanges.map((row) => [row.dossier, row.detected_at]));
  return dossiers.map(({ dossier }) =>
    aggregateNotification(
      dossier,
      byDossier.get(dossier),
      byDossier.get(dossier)?.group_arrival_at ?? arrivalByDossier.get(dossier),
      actionsByDossier.get(dossier) ?? [],
      latestByDossier.get(dossier) ?? null,
    ),
  );
}

export async function updateNotificationDossier(
  userId: UserId,
  update: NotificationUpdate,
  db: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<DossierNotification> {
  return db.transaction(async (trx) => {
    const personne = await getUserById(userId, trx);
    if (
      !personne ||
      !(await dossiersAccessibleToUser(update.dossier, userId, trx)).has(update.dossier)
    ) {
      throw new Error("Accès au dossier refusé");
    }
    if (update.arrival) {
      await trx("notification")
        .insert({
          dossier: update.dossier,
          personne: personne.id,
          updated_at: null,
          arrival_viewed: true,
          viewed_at: new Date(),
        })
        .onConflict(["dossier", "personne"])
        .merge(["arrival_viewed", "viewed_at"])
        // Older clients can acknowledge the original arrival only. A delayed
        // timer must never clear a more recent transfer to the same person.
        .whereRaw(
          "notification.group_arrival_at IS NULL OR date_trunc('milliseconds', notification.group_arrival_at) = ?::timestamptz",
          [update.arrivalAt ?? null],
        );
    }
    if (update.followRevision) {
      await trx("notification")
        .where({
          dossier: update.dossier,
          personne: personne.id,
          follow_revision: update.followRevision,
        })
        .update({ follow_revision: null, follow_at: null, viewed_at: new Date() });
    }
    if (update.revisions?.length) {
      // Acknowledge only the exact revisions the user saw, never "the latest".
      const actions = await trx("action_dossier")
        .select("id")
        .where({ dossier: update.dossier, author_petitionnaire: true })
        .whereRaw("data->>'notification' = 'true'")
        .whereIn("id", update.revisions);
      if (actions.length > 0)
        await trx("notification_review")
          .insert(actions.map(({ id }) => ({ action: id, personne: personne.id })))
          .onConflict(["action", "personne"])
          .ignore();
    }
    const [notification] = await getNotificationsForUser(userId, trx, update.dossier);
    if (!notification) throw new Error("Accès au dossier refusé");
    await trx("notification")
      .insert({
        dossier: update.dossier,
        personne: personne.id,
        viewed: notification.viewed,
        updated_at: notification.updated_at,
      })
      .onConflict(["dossier", "personne"])
      .merge(["viewed", "updated_at"]);
    return notification;
  });
}

// Refresh the legacy follower cache from detected revisions, never a broad DN date.
// The endpoint computes the authoritative personal aggregate, including arrivals.
export async function markDossiersUnreadForFollowers(
  modifiedAtByDossier: Map<DossierId, Date>,
  db: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<void> {
  if (modifiedAtByDossier.size === 0) return;
  const rows = await db("action_dossier as a")
    .join("edge_personne_follows_dossier as f", "f.dossier", "a.dossier")
    .select("a.dossier", "f.personne")
    .max("a.created_at as updated_at")
    .whereIn("a.dossier", [...modifiedAtByDossier.keys()])
    .where("a.author_petitionnaire", true)
    .whereRaw("a.data->>'notification' = 'true'")
    .groupBy("a.dossier", "f.personne");
  if (rows.length > 0)
    await db("notification")
      .insert(rows.map((row) => ({ ...row, viewed: false })))
      .onConflict(["dossier", "personne"])
      .merge(["updated_at", "viewed"]);
}
