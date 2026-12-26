import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "@testing-library/svelte";
import type { EmailDetail } from "@pitchou/types/adminEmails.ts";
import MailDetails from "./MailDetails.svelte";
import { formatDate } from "./labels.ts";

afterEach(cleanup);
const detail: EmailDetail = {
  row: {
    id: "record",
    source: "cnpn",
    kind: "cnpn",
    status: "sent",
    environment: "unrecorded",
    dossier: 12,
    dossier_name: "Projet",
    personne: null,
    first_names: null,
    last_name: null,
    email: "cnpn@test.fr",
    due_at: "2026-10-23T06:00:00Z",
    sent_at: "2026-10-23T06:01:00Z",
    created_at: "2026-10-23T06:00:00Z",
    retry_at: null,
    attempt_count: null,
    last_error: null,
    cancellation_reason: null,
    provider_message_id: "provider",
    subject: "Saisine CNPN",
    delivered_at: null,
    opened_at: null,
  },
  history: [],
  html: "<p>Message enregistré</p>",
  recipients: ["cnpn@test.fr"],
  cc: [],
  sentBy: "actor@test.fr",
  attachments: [],
  firstAttemptAt: null,
  readReceiptSentAt: null,
};

test("notification details show the reported failure reason as text and preserve acceptance history", async () => {
  const reason = '511 "User Unknown" <img src=x onerror="alert(1)">';
  render(MailDetails, {
    detail: {
      ...detail,
      row: {
        ...detail.row,
        source: "notification",
        kind: "arrival",
        status: "failed",
        last_error: reason,
      },
      history: [
        {
          id: "accepted",
          notification_id: "record",
          event: "sent",
          environment: "production",
          occurred_at: "2026-10-28T15:51:56Z",
          attempt: 1,
          details: {},
        },
        {
          id: "failure",
          notification_id: "record",
          event: "hard_bounce",
          environment: "production",
          occurred_at: "2026-10-28T15:51:59Z",
          attempt: 0,
          details: { reason, providerMessageId: "provider" },
        },
      ],
    },
    onClose: vi.fn(),
    trigger: null,
  });
  await expect.element(page.getByText("Échec de livraison signalé", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Pris en charge par Brevo", { exact: true })).toBeVisible();
  await expect
    .element(page.getByText("Livraison refusée définitivement", { exact: true }))
    .toBeVisible();
  await expect.element(page.getByText(reason, { exact: true })).toBeVisible();
  expect(document.querySelector(".mail-timeline img")).toBeNull();
});

function renderReceipt(event: "read_receipt" | "read_receipt_retry_expired", occurredAt: string) {
  render(MailDetails, {
    detail: {
      ...detail,
      row: { ...detail.row, opened_at: "2026-10-23T06:05:00Z" },
      readReceiptSentAt: event === "read_receipt" ? occurredAt : null,
      history: [
        {
          id: "receipt",
          notification_id: detail.row.id,
          event,
          environment: detail.row.environment,
          occurred_at: occurredAt,
          attempt: 0,
          details: {},
        },
      ],
    },
    onClose: vi.fn(),
    trigger: null,
  });

  return page.getByRole("list", { name: "Historique du mail" });
}

test("CNPN history and information show when Brevo acceptance of the receipt was confirmed", async () => {
  const confirmedAt = "2026-10-23T06:12:00Z";
  const label = "Prise en charge de l’accusé de lecture confirmée par Brevo";
  const timeline = renderReceipt("read_receipt", confirmedAt);
  await expect.element(timeline.getByText(label)).toBeVisible();
  await expect.element(timeline).toMatchTextContent(formatDate(confirmedAt));
  await page.getByRole("tab", { name: "Informations" }).click();
  await expect.element(page.getByText(label)).toBeVisible();
  expect(page.getByText(label).element().nextElementSibling?.textContent).toBe(
    formatDate(confirmedAt),
  );
});

test("Admin shows the receipt deadline and directs staff to Brevo without asserting a send", async () => {
  const deadline = "2026-10-23T06:30:00Z";
  const timeline = renderReceipt("read_receipt_retry_expired", deadline);
  await expect
    .element(timeline.getByText("Accusé de lecture non confirmé à la fin du délai de reprise"))
    .toBeVisible();
  await expect.element(timeline).toMatchTextContent(formatDate(deadline));
  await page.getByRole("tab", { name: "Informations" }).click();
  await expect
    .element(
      page.getByText("Reprises automatiques terminées. Vérifier la prise en charge dans Brevo."),
    )
    .toBeVisible();
});

test("an opening alone does not confirm the read receipt", async () => {
  render(MailDetails, {
    detail: { ...detail, row: { ...detail.row, opened_at: "2026-10-23T06:05:00Z" } },
    onClose: vi.fn(),
    trigger: null,
  });
  await page.getByRole("tab", { name: "Informations" }).click();
  await expect.element(page.getByText("Aucune confirmation enregistrée")).toBeVisible();
});
