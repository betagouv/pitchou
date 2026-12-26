import { afterEach, expect, test, vi } from "vitest";
import { processDossierCnpnEmailBrevoEvent } from "@pitchou/server/cnpnEmailBrevo.ts";
import { directDatabaseConnection as db } from "@pitchou/server/database.ts";
import * as receipts from "@pitchou/server/database/dossier_cnpn_email.ts";
import { emailFilters, emailOverview } from "@pitchou/server/database/email_monitoring.ts";
import * as emails from "@pitchou/server/emails.ts";
import {
  down,
  up,
} from "../../../../libs/database/migrations/20261226100000_limit-cnpn-read-receipt-retries.ts";
import { pendingCnpnEmail } from "./fixtures.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function setupReceipt() {
  const { id, event } = await pendingCnpnEmail("Unavailable");
  const replay = () => processDossierCnpnEmailBrevoEvent({ ...event, type: "opened" });
  const send = vi
    .spyOn(emails, "sendCnpnEmailReadReceipt")
    .mockResolvedValue({ messageId: "simulated" });
  vi.useFakeTimers({ toFake: ["Date"] });
  const start = Date.now();
  const advanceTo = (minutes: number) => vi.setSystemTime(start + minutes * 60_000);
  const row = () => db("dossier_cnpn_email_sent_event").where({ id }).first();
  return { id, event, replay, send, advanceTo, row };
}

test("a late opening cannot resend a receipt after the provider response was lost", async () => {
  const { replay, send, advanceTo } = await setupReceipt();
  send.mockRejectedValueOnce(new TypeError("Lost response"));
  await expect(replay()).rejects.toThrow("Lost response");
  advanceTo(35);
  expect(await replay()).toBe("processed");
  expect(send).toHaveBeenCalledOnce();
});

async function receiptHistory(id: string) {
  const filters = emailFilters(new URLSearchParams({ email: `cnpn:${id}` }));
  const { detail } = await emailOverview(filters, db);
  return detail!.history.filter(({ event }) => event.startsWith("read_receipt"));
}

test("Admin shows the expired deadline without needing another opening", async () => {
  const { id, replay, send, advanceTo, row } = await setupReceipt();
  send.mockRejectedValueOnce(new TypeError("Lost response"));
  await expect(replay()).rejects.toThrow("Lost response");
  const deadline = (await row()).read_receipt_retry_until;
  advanceTo(24);
  expect(await receiptHistory(id)).toEqual([]);
  advanceTo(25);
  expect(await receiptHistory(id)).toMatchObject([
    { event: "read_receipt_retry_expired", occurred_at: deadline },
  ]);
  expect(send).toHaveBeenCalledOnce();
});

test("Admin waits for an active receipt claim and honours late confirmation", async () => {
  const { id, replay, send, advanceTo, row } = await setupReceipt();
  send.mockRejectedValueOnce(new TypeError("Lost response"));
  await expect(replay()).rejects.toThrow("Lost response");
  advanceTo(24);
  vi.spyOn(receipts, "markDossierCnpnEmailReadReceiptSent").mockRejectedValueOnce(
    new Error("DB error"),
  );
  await expect(replay()).rejects.toThrow("DB error");
  advanceTo(26);
  expect(await receiptHistory(id)).toEqual([]);
  advanceTo(30);
  expect(await receiptHistory(id)).toMatchObject([{ event: "read_receipt_retry_expired" }]);
  await receipts.markDossierCnpnEmailReadReceiptSent(id, (await row()).read_receipt_claimed_at, db);
  expect(await receiptHistory(id)).toMatchObject([{ event: "read_receipt" }]);
});

const refusal = Object.assign(new Error("Refused"), { response: { status: 403 } });

test("a definitive first refusal allows a later retry", async () => {
  const { replay, send, advanceTo, row } = await setupReceipt();
  send.mockRejectedValueOnce(refusal);
  await expect(replay()).rejects.toBe(refusal);
  expect((await row()).read_receipt_retry_until).toBeNull();
  advanceTo(35);
  expect(await replay()).toBe("processed");
  expect(send).toHaveBeenCalledTimes(2);
  expect((await row()).read_receipt_sent_at).toBeInstanceOf(Date);
});

test("a retry refusal cannot extend or erase an earlier ambiguous attempt", async () => {
  const { replay, send, advanceTo, row } = await setupReceipt();
  send.mockRejectedValueOnce(new TypeError("Lost response")).mockRejectedValueOnce(refusal);
  await expect(replay()).rejects.toThrow("Lost response");
  const deadline = (await row()).read_receipt_retry_until;
  advanceTo(24);
  await expect(replay()).rejects.toBe(refusal);
  expect((await row()).read_receipt_retry_until).toEqual(deadline);
  advanceTo(25);
  expect(await replay()).toBe("processed");
  expect(send).toHaveBeenCalledTimes(2);
});

test("an unrecorded acceptance keeps its claim for late confirmation after the cutoff", async () => {
  const { id, replay, send, advanceTo, row } = await setupReceipt();
  vi.spyOn(receipts, "markDossierCnpnEmailReadReceiptSent").mockRejectedValueOnce(
    new Error("DB error"),
  );
  await expect(replay()).rejects.toThrow("DB error");
  const claim = (await row()).read_receipt_claimed_at;
  advanceTo(35);
  expect(await replay()).toBe("processed");
  expect(send).toHaveBeenCalledOnce();
  await receipts.markDossierCnpnEmailReadReceiptSent(id, claim, db);
  expect((await row()).read_receipt_sent_at).toBeInstanceOf(Date);
});

test("migration blocks legacy reclaims but preserves late confirmations and new openings", async () => {
  const { id, event, replay, send, advanceTo, row } = await setupReceipt();
  const claim = new Date(Date.now() - 60 * 60_000);
  const unopened = crypto.randomUUID();
  await db.transaction(async (trx) => {
    await down(trx);
    const messages = () => trx("dossier_cnpn_email_sent_event");
    const original = await messages().where({ id }).first();
    const opened = { status: "sent", opened_at: event.occurredAt, sent_at: event.occurredAt };
    await messages()
      .where({ id })
      .update({ ...opened, read_receipt_claimed_at: claim });
    await messages().insert([
      { ...original, ...opened, id: crypto.randomUUID() },
      { ...original, ...opened, id: crypto.randomUUID(), read_receipt_sent_at: claim },
      { ...original, ...opened, id: unopened, opened_at: null },
    ]);
    await up(trx);
    expect(await messages().whereNotNull("read_receipt_retry_until")).toHaveLength(2);
    // Simulate an old instance that only knows about the five-minute claim.
    const claimed = await messages()
      .whereNotNull("opened_at")
      .whereNull("read_receipt_sent_at")
      .update({ read_receipt_claimed_at: new Date() })
      .returning("id");
    expect(claimed).toEqual([]);
  });
  advanceTo(35);
  expect(await replay()).toBe("processed");
  expect(send).not.toHaveBeenCalled();
  await receipts.markDossierCnpnEmailReadReceiptSent(id, claim, db);
  expect((await row()).read_receipt_sent_at).toBeInstanceOf(Date);
  await processDossierCnpnEmailBrevoEvent({ ...event, type: "opened", requestId: unopened });
  expect(send).toHaveBeenCalledOnce();
});
