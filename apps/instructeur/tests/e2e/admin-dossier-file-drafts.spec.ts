import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

const pdf = (name: string) => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.4 " + name),
});

test("the CV picker stays with the right intervenant when the previous row is removed", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  const dossier = await createDossier(db, {
    source: "pitchou",
    demarche_number: null,
    primary_department: "75",
    main_activite: "Production énergie renouvelable - Éolien -  Suivi mortalité",
  });
  await loginAs(admin.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/dossiers/" + dossier.id);
  await page.getByRole("button", { name: /Ajouter un élément à « Qualification/u }).click();
  const first = page.locator("#intervenant-cv-0");
  await first.setInputFiles(pdf("premier.pdf"));
  await page.locator("#intervenant-cv-1").setInputFiles(pdf("second.pdf"));
  await page.getByRole("button", { name: "Supprimer [1] Qualification des intervenants" }).click();
  await expect(page.getByText("second.pdf", { exact: true })).toBeVisible();
  await expect(first).toHaveValue(/second\.pdf$/u);
});

test("a delayed dossier save keeps the next attachment for a separate save", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  const dossier = await createDossier(db, {
    source: "pitchou",
    demarche_number: null,
    primary_department: "75",
  });
  await loginAs(admin.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/dossiers/" + dossier.id);
  await page.locator('label[for="demandeur-physical"]').click();
  await page.locator("#physical-last-name").fill("Martin");
  await page.locator("#physical-first-names").fill("Camille");

  const input = page.locator("#supplemental-files");
  const save = page
    .locator("header.sticky")
    .getByRole("button", { name: "Enregistrer", exact: true });
  const feedback = page.locator("header.sticky").getByRole("status");
  const endpoint = E2E_ADMIN_BASE_URL + "/api/dossiers/" + dossier.id;
  const release = Promise.withResolvers<boolean>();
  await page.route(
    endpoint,
    async (route) => {
      if (await release.promise) await route.continue();
      else await route.abort();
    },
    { times: 1 },
  );
  try {
    await input.setInputFiles(pdf("plan.pdf"));
    const request = page.waitForRequest(endpoint);
    await save.click();
    expect((await request).postDataJSON().uploads.attachments).toMatchObject([
      { name: "plan.pdf" },
    ]);
    await input.setInputFiles(pdf("carte.pdf"));
    const draft = page.getByRole("listitem").filter({ hasText: "carte.pdf" });
    await expect(draft).toBeVisible();
    const response = page.waitForResponse(endpoint);
    release.resolve(true);
    expect((await response).ok()).toBe(true);
    await expect(page.getByRole("cell", { name: "plan.pdf" })).toBeVisible();
    await expect(draft).toBeVisible();
    const reminder = page.getByText(/pour joindre les nouveaux fichiers/u);
    await expect(reminder).toBeVisible();
    await expect(feedback).toBeEmpty();
    await expect(input).toHaveValue(/carte\.pdf$/u);

    await page.route(
      endpoint,
      (route) => route.fulfill({ status: 409, json: { message: "Enregistrement refusé" } }),
      { times: 1 },
    );
    await save.click();
    await expect(page.getByText("Enregistrement refusé")).toBeVisible();
    await expect(draft).toBeVisible();
    await expect(input).toHaveValue(/carte\.pdf$/u);

    const next = page.waitForRequest(endpoint);
    await save.click();
    expect((await next).postDataJSON().uploads.attachments).toMatchObject([{ name: "carte.pdf" }]);
    await expect(feedback).toHaveText("Dossier enregistré");
    await expect(draft).toHaveCount(0);
    await expect(input).toHaveValue("");
    await expect(reminder).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("cell", { name: "plan.pdf" })).toHaveCount(1);
    await expect(page.getByRole("cell", { name: "carte.pdf" })).toHaveCount(1);
  } finally {
    release.resolve(false);
  }
});
