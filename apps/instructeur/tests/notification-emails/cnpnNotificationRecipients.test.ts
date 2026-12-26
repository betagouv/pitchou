import { expect, test, vi } from "vitest";
import { directDatabaseConnection as db } from "@pitchou/server/database.ts";
import {
  markDossierCnpnEmailReadReceiptSent,
  recordDossierCnpnEmailBrevoEvent,
  releaseDossierCnpnEmailReadReceipt,
} from "@pitchou/server/database/dossier_cnpn_email.ts";
import { pendingCnpnEmail } from "./fixtures.ts";

const reason = "Adresse indisponible";
type Actor = Awaited<ReturnType<typeof pendingCnpnEmail>>["actor"];

const ineligibleSenders = {
  "a new mailbox": async (actor: Actor) => {
    await db("auth_user").where({ id: actor.id }).update({ email: "new@test.fr" });
    await db("auth_user").insert({ email: actor.email });
  },
  "an inactive account": async (actor: Actor) => {
    await db("auth_user").where({ id: actor.id }).update({ active: false });
  },
  "restricted dossier access": async (actor: Actor) => {
    await db("edge_groupe_instructeurs__dossier").where({ dossier: actor.dossier.id }).delete();
  },
  "an unidentified historical sender": async (_actor: Actor, id: string) => {
    await db("dossier_cnpn_email_sent_event").where({ id }).update({ sent_by: null });
  },
};

test.each(Object.entries(ineligibleSenders))(
  "records bounces and opens without notifying a sender with %s",
  async (_state, changeSender) => {
    const { actor, id, event } = await pendingCnpnEmail(reason);
    await changeSender(actor, id);
    const record = (changes = {}) =>
      db.transaction((trx) => recordDossierCnpnEmailBrevoEvent({ ...event, ...changes }, trx));
    const openedAt = new Date(+event.occurredAt + 1000);

    expect(await record()).toEqual({ matched: true, retryFailureNotification: false });
    expect(await record()).toEqual({ matched: true, retryFailureNotification: false });
    expect(await record({ type: "opened", occurredAt: openedAt })).toEqual({ matched: true });
    const row = await db("dossier_cnpn_email_sent_event").where({ id }).first();
    expect(row).toMatchObject({
      status: "sent",
      opened_at: openedAt,
      delivery_failed_at: event.occurredAt,
      delivery_failure_reason: reason,
      read_receipt_claimed_at: null,
      read_receipt_sent_at: null,
      failure_notification_claimed_at: null,
      failure_notification_first_attempt_at: null,
      failure_notification_sent_at: null,
    });
  },
);

test.each([
  ["soft_bounce", "failureNotification", "failure_notification_claimed_at"],
  ["opened", "readReceipt", "read_receipt_claimed_at"],
] as const)(
  "retains a %s notification claim if the sender's mailbox changes",
  async (type, key, claimColumn) => {
    const { actor, id, event } = await pendingCnpnEmail(reason);
    const record = () =>
      db.transaction((trx) => recordDossierCnpnEmailBrevoEvent({ ...event, type }, trx));

    const result = await record();
    const claim = result.matched ? result[key] : undefined;
    expect(claim?.claimedAt).toBeInstanceOf(Date);
    await db("auth_user").where({ id: actor.id }).update({ email: "new@test.fr" });

    const replay = await record();
    expect(replay).toEqual(
      type === "opened" ? { matched: true } : { matched: true, retryFailureNotification: false },
    );
    expect(await db("dossier_cnpn_email_sent_event").where({ id }).first()).toMatchObject({
      [claimColumn]: claim?.claimedAt,
    });
  },
);

test("a sender with full read access keeps the same mailbox and read receipt deduplication", async () => {
  const { actor, id, event } = await pendingCnpnEmail(reason);
  await db("auth_user").where({ id: actor.id }).update({ email: actor.email.toUpperCase() });
  await db("edge_groupe_instructeurs__dossier")
    .where({ dossier: actor.dossier.id })
    .update({ access_level: "read" });
  const record = () =>
    db.transaction((trx) => recordDossierCnpnEmailBrevoEvent({ ...event, type: "opened" }, trx));

  const result = await record();
  expect(result).toMatchObject({ matched: true, readReceipt: { sentByEmail: actor.email } });
  if (!result.matched || !result.readReceipt) throw new Error("Missing read receipt claim");
  expect(await record()).toEqual({ matched: true, retryReadReceipt: true });
  await markDossierCnpnEmailReadReceiptSent(id, result.readReceipt.claimedAt, db);
  expect(await record()).toEqual({ matched: true });
});

test.each(["sent", "released"] as const)(
  "a duplicate opening sees the receipt being %s by a concurrent transaction",
  async (outcome) => {
    const { id, event } = await pendingCnpnEmail(reason);
    const opened = { ...event, type: "opened" as const };
    const first = await recordDossierCnpnEmailBrevoEvent(opened, db);
    if (!first.matched || !first.readReceipt) throw new Error("Missing read receipt claim");
    const { claimedAt } = first.readReceipt;

    const completion = await db.transaction();
    let replay: ReturnType<typeof recordDossierCnpnEmailBrevoEvent> | undefined;
    try {
      const {
        rows: [blocker],
      } = await completion.raw("select pg_backend_pid() as pid");
      if (outcome === "sent") await markDossierCnpnEmailReadReceiptSent(id, claimedAt, completion);
      else await releaseDossierCnpnEmailReadReceipt(id, claimedAt, completion);

      // Commit only once the duplicate has reached the row, without relying on a delay.
      let finished = false;
      replay = recordDossierCnpnEmailBrevoEvent(opened, db).finally(() => {
        finished = true;
      });
      await vi.waitFor(
        async () => {
          const { rows } = await db.raw(
            "select pid from pg_stat_activity where datname = current_database() and ? = any(pg_blocking_pids(pid))",
            [blocker.pid],
          );
          expect(finished || rows.length > 0).toBe(true);
        },
        { timeout: 3000 },
      );
      await completion.commit();
      const result = await replay;
      if (outcome === "sent") expect(result).toEqual({ matched: true });
      else expect(result).toMatchObject({ matched: true, readReceipt: { eventId: id } });
    } finally {
      if (!completion.isCompleted()) await completion.rollback();
      await replay;
    }
  },
);
