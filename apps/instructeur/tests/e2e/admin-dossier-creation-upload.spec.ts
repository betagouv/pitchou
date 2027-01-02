import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { fillFullForm } from "../helpers/adminDossierCreation.ts";

test("dossier creation locks the submitted fields and restores the draft on upload failure", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  await loginAs(admin.codeAcces);
  await fillFullForm(page);
  const project = page.locator("#project-name");
  const files = page.locator("#supplemental-files");
  const submit = page.getByRole("button", { name: "Créer le dossier", exact: true });
  await files.setInputFiles({
    name: "plan.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });

  const release = Promise.withResolvers<void>();
  const endpoint = "**/api/fichiers/upload-url";
  await page.route(
    endpoint,
    async (route) => {
      await release.promise;
      await route.fulfill({ status: 503, json: { message: "Envoi indisponible" } });
    },
    { times: 1 },
  );
  try {
    const request = page.waitForRequest(endpoint);
    await submit.click();
    await request;
    await expect(project).toBeDisabled();
    await expect(files).toBeDisabled();
    await files.evaluate((input) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(["%PDF-1.4"], "autre.pdf", { type: "application/pdf" }));
      input.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer }));
    });
  } finally {
    release.resolve();
  }

  await expect(page.getByRole("alert").filter({ hasText: "Envoi indisponible" })).toBeVisible();
  await expect(project).toBeEditable();
  await expect(project).toHaveValue("Projet Seine");
  await expect(files).toBeEnabled();
  await expect(page.getByText("plan.pdf", { exact: true })).toBeVisible();
  await project.fill("Projet Loire");
  await submit.click();
  await expect(page.locator("header.sticky").getByRole("status")).toHaveText("Dossier créé");
  await expect(project).toHaveValue("Projet Loire");
  await expect(page.getByRole("cell", { name: "plan.pdf" })).toHaveCount(1);
});
