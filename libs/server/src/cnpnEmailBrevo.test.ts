import { beforeEach, expect, test, vi } from "vitest";

const {
  markDossierCnpnEmailReadReceiptSent,
  recordDossierCnpnEmailBrevoEvent,
  releaseDossierCnpnEmailReadReceipt,
  sendCnpnEmailReadReceipt,
  sendCnpnEmailDeliveryFailure,
  completeFailureNotification,
  transaction,
} = vi.hoisted(() => ({
  markDossierCnpnEmailReadReceiptSent: vi.fn(),
  recordDossierCnpnEmailBrevoEvent: vi.fn(),
  releaseDossierCnpnEmailReadReceipt: vi.fn(),
  sendCnpnEmailReadReceipt: vi.fn(),
  sendCnpnEmailDeliveryFailure: vi.fn(),
  completeFailureNotification: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("./database.ts", () => ({ directDatabaseConnection: { transaction } }));
vi.mock("./database/dossier_cnpn_email.ts", () => ({
  markDossierCnpnEmailReadReceiptSent,
  recordDossierCnpnEmailBrevoEvent,
  releaseDossierCnpnEmailReadReceipt,
}));
vi.mock("./emails.ts", () => ({
  sendCnpnEmailReadReceipt,
  isDefinitiveEmailSendFailure: () => false,
}));
vi.mock("./emails/cnpnFailure.ts", () => ({ sendCnpnEmailDeliveryFailure }));
vi.mock("./database/dossier_cnpn_email/failure.ts", () => ({ completeFailureNotification }));

import { processDossierCnpnEmailBrevoEvent } from "./cnpnEmailBrevo.ts";

const event = {
  type: "opened" as const,
  providerMessageId: "provider-id",
  recipientEmail: "cnpn@example.com",
  occurredAt: new Date("2026-09-04T08:00:00Z"),
};
const claimedAt = new Date("2026-09-04T08:01:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  transaction.mockImplementation(async (callback) => callback("transaction"));
  markDossierCnpnEmailReadReceiptSent.mockResolvedValue(undefined);
  releaseDossierCnpnEmailReadReceipt.mockResolvedValue(undefined);
  sendCnpnEmailReadReceipt.mockResolvedValue({ messageId: "receipt-message-id" });
  sendCnpnEmailDeliveryFailure.mockResolvedValue({ messageId: "failure-message-id" });
  completeFailureNotification.mockResolvedValue(undefined);
});

test("alerte l'expéditeur d'un échec et libère la notification si l'envoi échoue", async () => {
  const failureNotification = {
    eventId: "email-event-id",
    claimedAt,
    sentByEmail: "sender@test.fr",
    dossierId: 42,
    subject: "Saisine",
    reason: "552 5.3.4 Error: message file too big",
  };
  recordDossierCnpnEmailBrevoEvent.mockResolvedValue({ matched: true, failureNotification });
  const bounce = { ...event, type: "soft_bounce" as const, reason: failureNotification.reason };
  sendCnpnEmailDeliveryFailure.mockRejectedValueOnce(new Error("unavailable"));
  await expect(processDossierCnpnEmailBrevoEvent(bounce)).rejects.toThrow("unavailable");
  expect(completeFailureNotification).toHaveBeenCalledWith(
    "email-event-id",
    claimedAt,
    false,
    undefined,
    false,
  );

  await expect(processDossierCnpnEmailBrevoEvent(bounce)).resolves.toBe("processed");
  expect(sendCnpnEmailDeliveryFailure).toHaveBeenCalledWith("sender@test.fr", failureNotification);
  expect(completeFailureNotification).toHaveBeenLastCalledWith("email-event-id", claimedAt, true);
  expect(sendCnpnEmailReadReceipt).not.toHaveBeenCalled();
});

test("envoie un accusé au gestionnaire lors de la première ouverture", async () => {
  recordDossierCnpnEmailBrevoEvent.mockResolvedValue({
    matched: true,
    readReceipt: {
      eventId: "email-event-id",
      claimedAt,
      sentByEmail: "instructeur@example.com",
      dossierId: 42,
      subject: "Saisine du CNPN - Projet test",
    },
  });

  await expect(processDossierCnpnEmailBrevoEvent(event)).resolves.toBe("processed");

  expect(recordDossierCnpnEmailBrevoEvent).toHaveBeenCalledWith(event, "transaction");
  expect(sendCnpnEmailReadReceipt).toHaveBeenCalledWith("instructeur@example.com", {
    eventId: "email-event-id",
    dossierId: 42,
    originalSubject: "Saisine du CNPN - Projet test",
  });
  expect(markDossierCnpnEmailReadReceiptSent).toHaveBeenCalledWith("email-event-id", claimedAt);
});

test("n'envoie pas plusieurs accusés pour la même ouverture", async () => {
  recordDossierCnpnEmailBrevoEvent.mockResolvedValue({ matched: true });

  await expect(processDossierCnpnEmailBrevoEvent(event)).resolves.toBe("processed");

  expect(sendCnpnEmailReadReceipt).not.toHaveBeenCalled();
});

test("demande un nouvel essai pendant l'envoi d'un accusé", async () => {
  recordDossierCnpnEmailBrevoEvent.mockResolvedValue({
    matched: true,
    retryReadReceipt: true,
  });

  await expect(processDossierCnpnEmailBrevoEvent(event)).resolves.toBe("retry");

  expect(sendCnpnEmailReadReceipt).not.toHaveBeenCalled();
});

test("releases a receipt after an ambiguous error without resetting its retry deadline", async () => {
  recordDossierCnpnEmailBrevoEvent.mockResolvedValue({
    matched: true,
    readReceipt: {
      eventId: "email-event-id",
      claimedAt,
      firstAttempt: true,
      sentByEmail: "instructeur@example.com",
      dossierId: 42,
      subject: "Saisine du CNPN - Projet test",
    },
  });
  sendCnpnEmailReadReceipt.mockRejectedValueOnce(new Error("Brevo unavailable"));

  await expect(processDossierCnpnEmailBrevoEvent(event)).rejects.toThrow("Brevo unavailable");

  expect(releaseDossierCnpnEmailReadReceipt).toHaveBeenCalledWith(
    "email-event-id",
    claimedAt,
    expect.objectContaining({ transaction }),
    false,
  );
  expect(markDossierCnpnEmailReadReceiptSent).not.toHaveBeenCalled();
});
