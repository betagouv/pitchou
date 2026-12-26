import { afterEach, expect, test, vi } from "vitest";
import { processDossierCnpnEmailBrevoEvent } from "@pitchou/server/cnpnEmailBrevo.ts";
import * as receipts from "@pitchou/server/database/dossier_cnpn_email.ts";
import * as failures from "@pitchou/server/database/dossier_cnpn_email/failure.ts";
import * as emails from "@pitchou/server/emails.ts";
import * as alerts from "@pitchou/server/emails/cnpnFailure.ts";
import { pendingCnpnEmail } from "./fixtures.ts";

afterEach(() => vi.restoreAllMocks());

test.each(["opened", "soft_bounce"] as const)(
  "replaying %s waits if Brevo accepted the notification but recording it failed",
  async (type) => {
    const { event } = await pendingCnpnEmail("Unavailable");
    const replay = () => processDossierCnpnEmailBrevoEvent({ ...event, type });
    const error = new Error("Database unavailable");
    const accepted = { messageId: "simulated" };
    const receipt = vi.spyOn(emails, "sendCnpnEmailReadReceipt").mockResolvedValue(accepted);
    const alert = vi.spyOn(alerts, "sendCnpnEmailDeliveryFailure").mockResolvedValue(accepted);
    if (type === "opened") {
      vi.spyOn(receipts, "markDossierCnpnEmailReadReceiptSent").mockRejectedValueOnce(error);
    } else {
      vi.spyOn(failures, "completeFailureNotification").mockRejectedValueOnce(error);
    }

    await expect(replay()).rejects.toBe(error);
    const result = await replay();
    expect(type === "opened" ? receipt : alert).toHaveBeenCalledOnce();
    expect(result).toBe("retry");
  },
);
