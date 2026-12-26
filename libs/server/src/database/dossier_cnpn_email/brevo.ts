import type { Knex } from "knex";
import { directDatabaseConnection } from "../../database.ts";
import type Dossier from "@pitchou/types/database/public/Dossier.ts";
import type { DossierCnpnEmailBrevoEvent } from "../../cnpnEmailBrevo.ts";
import { recordDeliveryFailure, type FailureNotification } from "./failure.ts";
import { eligibleCnpnSender } from "./sender.ts";

export const READ_RECEIPT_CLAIM_MS = 5 * 60_000;

export async function recordDossierCnpnEmailBrevoEvent(
  event: DossierCnpnEmailBrevoEvent,
  db: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<
  | { matched: false }
  | {
      matched: true;
      readReceipt?: {
        eventId: string;
        claimedAt: Date;
        firstAttempt: boolean;
        sentByEmail: string;
        dossierId: Dossier["id"];
        subject: string;
      };
      retryReadReceipt?: boolean;
      failureNotification?: FailureNotification;
      retryFailureNotification?: boolean;
    }
> {
  if (event.type === "opened" && !db.isTransaction) {
    return db.transaction((trx) => recordDossierCnpnEmailBrevoEvent(event, trx));
  }

  const column = event.type === "delivered" ? "delivered_at" : "opened_at";
  const messageQuery = db("dossier_cnpn_email_sent_event");
  if (event.requestId) messageQuery.where({ id: event.requestId });
  else messageQuery.where({ status: "sent", provider_message_id: event.providerMessageId });
  // Duplicate openings may leave opened_at unchanged. Lock the row through the receipt decision.
  if (event.type === "opened") messageQuery.forUpdate().select("read_receipt_retry_until");
  const message = await messageQuery.first(["id", "recipient_email", "status", "created_at"]);
  if (!message) return { matched: false };

  if (message.status === "pending") {
    await db("dossier_cnpn_email_sent_event").where({ id: message.id, status: "pending" }).update({
      status: "sent",
      sent_at: message.created_at,
      provider_message_id: event.providerMessageId,
    });
  }
  if (message.recipient_email !== event.recipientEmail.toLowerCase()) return { matched: true };

  if (event.type !== "delivered" && event.type !== "opened") {
    return recordDeliveryFailure(message.id, event, db);
  }

  const match = { id: message.id, status: "sent" };
  const query = db("dossier_cnpn_email_sent_event").where(match);
  query.andWhere((builder) => builder.whereNull(column).orWhere(column, ">", event.occurredAt));
  const updated = await query.update({ [column]: event.occurredAt }).returning("id");

  if (event.type === "opened") {
    const deadline = message.read_receipt_retry_until;
    if (deadline && +deadline <= Date.now()) return { matched: true };
    const receipt = await claimReadReceipt(match, !deadline, db);
    if (receipt) return receipt;
  }

  if (updated.length > 0 && event.type !== "opened") return { matched: true };
  const existing = await db("dossier_cnpn_email_sent_event")
    .where(match)
    .first([
      "read_receipt_claimed_at",
      "read_receipt_sent_at",
      db.raw("exists (?) as sender_eligible", [eligibleCnpnSender(db)]),
    ]);
  if (
    existing &&
    event.type === "opened" &&
    existing.sender_eligible &&
    !existing.read_receipt_sent_at &&
    existing.read_receipt_claimed_at
  ) {
    return { matched: true, retryReadReceipt: true };
  }
  return existing ? { matched: true } : { matched: false };
}

export async function markDossierCnpnEmailReadReceiptSent(
  eventId: string,
  claimedAt: Date,
  db: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<void> {
  await db("dossier_cnpn_email_sent_event")
    .where({ id: eventId, read_receipt_claimed_at: claimedAt })
    .whereNull("read_receipt_sent_at")
    .update({ read_receipt_sent_at: db.fn.now(), read_receipt_claimed_at: null });
}

export async function releaseDossierCnpnEmailReadReceipt(
  eventId: string,
  claimedAt: Date,
  db: Knex.Transaction | Knex = directDatabaseConnection,
  definitiveFirstFailure = false,
): Promise<void> {
  await db("dossier_cnpn_email_sent_event")
    .where({ id: eventId, read_receipt_claimed_at: claimedAt })
    .whereNull("read_receipt_sent_at")
    .update({
      read_receipt_claimed_at: null,
      ...(definitiveFirstFailure ? { read_receipt_retry_until: null } : {}),
    });
}

async function claimReadReceipt(
  match: { id: string; status: string },
  firstAttempt: boolean,
  db: Knex.Transaction | Knex,
) {
  // The database sets the deadline on the first claim and rejects expired claims.
  const claimedAt = new Date();
  const claimExpiredBefore = new Date(claimedAt.getTime() - READ_RECEIPT_CLAIM_MS);
  const [receipt] = await db("dossier_cnpn_email_sent_event")
    .where(match)
    .whereExists(eligibleCnpnSender(db))
    .whereNull("read_receipt_sent_at")
    .andWhere((builder) =>
      builder
        .whereNull("read_receipt_claimed_at")
        .orWhere("read_receipt_claimed_at", "<", claimExpiredBefore),
    )
    .update({ read_receipt_claimed_at: claimedAt })
    .returning<{ id: string; dossier: Dossier["id"]; sent_by_email: string; subject: string }[]>([
      "id",
      "dossier",
      "sent_by_email",
      "subject",
    ]);
  if (receipt) {
    return {
      matched: true,
      readReceipt: {
        eventId: receipt.id,
        claimedAt,
        firstAttempt,
        sentByEmail: receipt.sent_by_email,
        dossierId: receipt.dossier,
        subject: receipt.subject,
      },
    };
  }
}
