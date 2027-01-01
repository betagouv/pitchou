import { motifDerogationOptions } from "@pitchou/common/dossierFormOptions.ts";
import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

const pdf = (name: string) => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.4 " + name),
});

test.beforeEach(async ({ page, db, loginAs }) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  const dossier = await createDossier(db, {
    source: "pitchou",
    demarche_number: null,
    primary_department: "75",
    main_activite: "Production énergie renouvelable - Éolien -  Suivi mortalité",
    motif_derogation: motifDerogationOptions[4],
    scientifique_previous_assessment: true,
    scientifique_mortality_measures_taken: true,
  });
  await loginAs(admin.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/dossiers/" + dossier.id);
  await page.locator('label[for="demandeur-physical"]').click();
  await page.locator("#physical-last-name").fill("Martin");
  await page.locator("#physical-first-names").fill("Camille");
});

test("reopened scientific file inputs show the attachments that will be saved", async ({
  page,
}) => {
  const scientificType = "scientific-request-type-0";
  const toggle = (id: string) => page.locator('label[for="' + id + '"]').click();
  await toggle(scientificType);
  const fields = [
    ["purpose-files", scientificType, scientificType],
    ["previous-assessment-files", "previous-assessment-non", "previous-assessment-oui"],
    ["mortality-measure-files", "mortality-measures-non", "mortality-measures-oui"],
  ] as const;
  for (const [id, hide, show] of fields) {
    const input = page.locator("#" + id);
    const names = [id + "-1.pdf", id + "-2.pdf"];
    await input.setInputFiles(names.map(pdf));
    await toggle(hide);
    await expect(input).toHaveCount(0);
    await toggle(show);
    await expect(input).toBeVisible();
    const selected = await input.evaluate((node: HTMLInputElement) =>
      Array.from(node.files ?? [], (file) => file.name),
    );
    expect(selected).toEqual(names);
  }
  const header = page.locator("header.sticky");
  await header.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(header.getByRole("status")).toHaveText("Dossier enregistré");
  for (const [id] of fields) {
    await expect(page.locator("#" + id)).toHaveValue("");
    for (const suffix of ["-1.pdf", "-2.pdf"]) {
      await expect(page.getByRole("cell", { name: id + suffix, exact: true })).toHaveCount(1);
    }
  }
});

test("an attachment reopened during a save stays selected for the next save", async ({ page }) => {
  const input = page.locator("#previous-assessment-files");
  await input.setInputFiles(pdf("bilan.pdf"));
  await page.locator('label[for="previous-assessment-non"]').click();
  await expect(input).toHaveCount(0);

  const header = page.locator("header.sticky");
  const save = header.getByRole("button", { name: "Enregistrer", exact: true });
  const endpoint = /\/api\/dossiers\/\d+$/u;
  const release = Promise.withResolvers<void>();
  await page.route(
    endpoint,
    async (route) => {
      await release.promise;
      await route.continue();
    },
    { times: 1 },
  );
  try {
    const request = page.waitForRequest(endpoint);
    await save.click();
    expect((await request).postDataJSON().uploads).toBeUndefined();
    await page.locator('label[for="previous-assessment-oui"]').click();
    await expect(input).toHaveValue(/bilan\.pdf$/u);
  } finally {
    release.resolve();
  }

  const reminder = page.getByText(/pour joindre les nouveaux fichiers/u);
  await expect(reminder).toBeVisible();
  await expect(input).toHaveValue(/bilan\.pdf$/u);
  await expect(header.getByRole("status")).toBeEmpty();
  await save.click();
  await expect(header.getByRole("status")).toHaveText("Dossier enregistré");
  await expect(reminder).toHaveCount(0);
  await expect(input).toHaveValue("");
  await page.reload();
  await expect(page.getByRole("cell", { name: "bilan.pdf", exact: true })).toHaveCount(1);
});
