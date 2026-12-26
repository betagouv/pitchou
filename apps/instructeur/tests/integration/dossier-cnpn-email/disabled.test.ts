import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { createInstructeurWithDossier } from "../../factories/index.ts";
import { fetchAuthenticated } from "../../helpers/auth.ts";
import { db } from "../../setup/db.ts";
import { INTEGRATION_BASE_URL } from "../../setup/integration-global.ts";

test("disabled delivery leaves no pending CNPN send when the draft is edited and retried", async () => {
  const { cap, dossier } = await createInstructeurWithDossier(db);
  const url = `${INTEGRATION_BASE_URL}/dossier/${dossier.id}/cnpn-email`;
  const requestId = randomUUID();

  for (const subject of ["Saisine CNPN", "Saisine CNPN corrigée"]) {
    const response = await fetchAuthenticated(cap, url, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId,
        subject,
        htmlBody: "<p>Bonjour</p>",
        cc: [],
        attachmentIds: [],
      }),
    });
    expect.soft(response.status).toBe(403);
    expect.soft(await response.json()).toMatchObject({
      message: "L'envoi de mails est désactivé dans cet environnement.",
    });
  }
  expect(
    await db("dossier_cnpn_email_sent_event").where({ dossier: dossier.id }).pluck("status"),
  ).toEqual([]);
});
