import { expect, test, vi } from "vitest";
import { directDatabaseConnection as db } from "@pitchou/server/database.ts";
import { dispatch, setup } from "./fixtures.ts";

const minutesAfter = (date: Date, minutes: number) => new Date(+date + minutes * 60_000);
const reject = () => ({ response: new Response(null, { status: 429 }) });

test("uses a fresh provider key for a different mailbox after a definitive rejection", async () => {
  const { action, recipient } = await setup();
  await action("avis_modifie");
  const row = await db("email_notification_outbox").first();
  const send = vi
    .fn()
    .mockRejectedValueOnce(reject())
    .mockRejectedValueOnce(reject())
    .mockResolvedValue({ messageId: "accepted-at-current-address" });
  await dispatch(row.due_at, send);
  await db("auth_user").where({ id: recipient.id }).update({ email: "new@test.fr" });
  await dispatch(minutesAfter(row.due_at, 2), send);
  await db("auth_user").where({ id: recipient.id }).update({ email: "NEW@test.fr" });
  await dispatch(minutesAfter(row.due_at, 4), send);

  expect(send).toHaveBeenCalledTimes(3);
  const [first, replacement, retry] = send.mock.calls.map(([message]) => message);
  expect(first.to).toEqual([recipient.email]);
  expect(replacement.to).toEqual(["new@test.fr"]);
  expect(replacement.headers.idempotencyKey).not.toEqual(first.headers.idempotencyKey);
  expect(retry).toEqual(replacement);
  expect(await db("email_notification_outbox").where({ id: row.id }).first()).toMatchObject({
    status: "sent",
    message: replacement,
    attempt_count: 3,
    provider_message_id: "accepted-at-current-address",
  });
});

test("preserves the original evidence when the mailbox changes after an ambiguous acceptance", async () => {
  const { action, recipient } = await setup();
  await action("avis_modifie");
  const row = await db("email_notification_outbox").first();
  const send = vi.fn().mockRejectedValueOnce(new Error("Accepted but response lost"));
  await dispatch(row.due_at, send);
  await db("auth_user").where({ id: recipient.id }).update({ email: "new@test.fr" });
  await Promise.all([
    dispatch(minutesAfter(row.due_at, 2), send),
    dispatch(minutesAfter(row.due_at, 2), send),
  ]);
  await db("auth_user").where({ id: recipient.id }).update({ email: recipient.email });
  await dispatch(minutesAfter(row.due_at, 4), send);

  expect(send).toHaveBeenCalledTimes(1);
  expect(await db("email_notification_outbox").where({ id: row.id }).first()).toMatchObject({
    status: "uncertain",
    first_attempt_at: row.due_at,
    last_error: "recipient_address_changed",
    message: send.mock.calls[0][0],
    attempt_count: 1,
    claimed_at: null,
  });
  expect(
    await db("email_notification_history").where({
      notification_id: row.id,
      event: "uncertain",
    }),
  ).toMatchObject([{ details: { errorCategory: "recipient_address_changed" } }]);
});
