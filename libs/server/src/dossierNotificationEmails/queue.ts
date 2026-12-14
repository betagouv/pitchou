import { randomUUID } from "node:crypto";
import { normalizeEmail } from "@pitchou/common/stringManipulation.ts";
import type { Knex } from "knex";
import { dossierAccessSql } from "../dossierRouting/access.ts";
import type { EmailMessage } from "../emails.ts";
import { cancelIneligibleNotifications } from "./cancellation.ts";
import { updateNotifications } from "./history.ts";
import { notificationEmailMessage } from "./message.ts";
import { stagingSuppressesMessage, suppressNotification } from "./suppression.ts";

export type PendingEmail = {
  id: string;
  personne: number;
  dossier: number;
  kind: "assignment" | "novelty" | "arrival";
  batch_key: string;
  first_attempt_at: Date | null;
  message: EmailMessage | null;
  attempt_count: number;
};

export function dueEmails(
  db: Knex | Knex.Transaction,
  now: Date,
  dossier?: number,
  kind?: PendingEmail["kind"],
) {
  const query = db("email_notification_outbox")
    .where({ status: "pending" })
    .where("due_at", "<=", now)
    .andWhere((q) => q.whereNull("retry_at").orWhere("retry_at", "<=", now))
    .andWhere((q) =>
      q.whereNull("claimed_at").orWhere("claimed_at", "<", new Date(now.getTime() - 120_000)),
    );
  if (dossier !== undefined) query.where({ dossier });
  if (kind || dossier !== undefined) query.where({ kind: kind ?? "assignment" });
  return query;
}

export async function claimEmail(
  db: Knex,
  id: string,
  now: Date,
  siteUrl: string,
): Promise<PendingEmail | undefined> {
  return db.transaction(async (trx) => {
    await trx.raw("select pg_advisory_xact_lock(2105102026)");
    const candidate = await trx("email_notification_outbox")
      .where({ id })
      .first("dossier", "personne");
    if (!candidate) return undefined;
    await cancelIneligibleNotifications(trx, {
      dossiers: [candidate.dossier],
      users: [candidate.personne],
    });
    const row = await dueEmails(trx, now)
      .where({ id })
      .forUpdate()
      .skipLocked()
      .first<PendingEmail>();
    if (!row) return undefined;
    const recipient = await recipientForEmail(trx, row);
    if (!recipient) {
      await updateNotifications(trx, (db) => db("email_notification_outbox").where({ id }), {
        status: "cancelled",
        claimed_at: null,
        cancellation_reason: "lost_access",
      });
      return undefined;
    }
    const addressChanged =
      row.message !== null &&
      (row.message.to.length !== 1 ||
        normalizeEmail(row.message.to[0].trim()) !== normalizeEmail(recipient.email.trim()));
    const retryExpired =
      row.first_attempt_at && now.getTime() - row.first_attempt_at.getTime() >= 25 * 60_000;
    // A crash or lost response may hide an accepted message. Keep its payload
    // for reconciliation when the mailbox changed or deduplication may expire.
    if (row.first_attempt_at && (addressChanged || retryExpired)) {
      await updateNotifications(trx, (db) => db("email_notification_outbox").where({ id }), {
        status: "uncertain",
        claimed_at: null,
        last_error: addressChanged ? "recipient_address_changed" : "deduplication_window_expired",
      });
      return undefined;
    }
    // A different mailbox can receive a fresh attempt once all prior attempts
    // were explicitly rejected. Its provider key identifies the new payload.
    const message =
      row.message && !addressChanged
        ? row.message
        : notificationEmailMessage(
            { ...row, ...recipient, id: addressChanged ? randomUUID() : row.id },
            siteUrl,
          );
    if (stagingSuppressesMessage(message)) {
      await suppressNotification(trx, id);
      return undefined;
    }
    await updateNotifications(trx, (db) => db("email_notification_outbox").where({ id }), {
      claimed_at: now,
      first_attempt_at: row.first_attempt_at ?? now,
      message: JSON.stringify(message),
      attempt_count: row.attempt_count + 1,
    });
    // Keep the persisted pre-claim anchor so failure handling can distinguish
    // a first potentially accepted attempt from an earlier unresolved attempt.
    return { ...row, message };
  });
}

function recipientForEmail(trx: Knex.Transaction, row: PendingEmail) {
  const recipientQuery = trx("auth_user as p")
    .join("email_notification_preferences as pref", "pref.personne", "p.id")
    .join("dossier as d", "d.id", trx.raw("?", [row.dossier]))
    .where({ "p.id": row.personne })
    .whereRaw(`${dossierAccessSql("d.id", "p.id")} IS NOT NULL`)
    .where(`pref.${row.kind}`, true)
    .whereNotNull("p.email");
  if (row.kind === "arrival")
    recipientQuery.whereExists(
      trx("user_groupe as cg")
        .join("groupe_instructeurs as g", "g.id", "cg.groupe_instructeurs")
        .where("g.active", true)
        .join(
          "edge_groupe_instructeurs__dossier as gd",
          "gd.groupe_instructeurs",
          "cg.groupe_instructeurs",
        )
        .select(trx.raw("1"))
        .where("cg.user_id", trx.ref("p.id"))
        .where("gd.dossier", trx.ref("d.id"))
        .modify((q) => {
          if (row.kind === "arrival")
            q.whereExists(
              trx("email_notification_groupe_arrival as arrival")
                .select(trx.raw("1"))
                .where("arrival.dossier", row.dossier)
                .where("arrival.revision", row.batch_key)
                .where("arrival.groupe_instructeurs", trx.ref("gd.groupe_instructeurs")),
            );
        }),
    );
  if (row.kind !== "arrival")
    recipientQuery.whereExists(
      trx("edge_personne_follows_dossier as f")
        .select(trx.raw("1"))
        .where({ "f.personne": row.personne, "f.dossier": row.dossier }),
    );
  return recipientQuery.first<{
    email: string;
    name: string | null;
    enjeu: boolean | null;
    restricted: boolean;
    groupArrival: boolean;
    demarche_numerique_number: number | null;
  }>([
    "p.email",
    "d.name",
    "d.enjeu",
    "d.demarche_numerique_number",
    trx.raw(`EXISTS (SELECT 1 FROM notification n WHERE n.dossier = d.id
      AND n.personne = p.id AND n.group_arrival_at IS NOT NULL) AS "groupArrival"`),
    trx.raw(`${dossierAccessSql("d.id", "p.id")} = 'lecture' as restricted`),
  ]);
}
