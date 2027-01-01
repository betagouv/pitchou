import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { SIRET } from "../factories/porteurDeProjet.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

test.beforeEach(async ({ page, db, loginAs }) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  await db("entreprise").insert({ siret: SIRET, legal_name: "Entreprise initiale" });
  const [porteur] = await db("porteur_de_projet")
    .insert({ personne_morale: SIRET })
    .returning("id");
  const dossier = await createDossier(db, {
    source: "pitchou",
    demarche_number: null,
    primary_department: "75",
    porteur_de_projet: porteur.id,
  });
  await loginAs(admin.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/dossiers/" + dossier.id);
});

test("the company details choice only applies to the selected SIRET", async ({ page, db }) => {
  const input = page.locator("#legal-siret");
  const keep = page.locator("#company-details-keep");
  const reset = page.locator("#company-details-reset");
  const header = page.locator("header.sticky");
  const save = header.getByRole("button", { name: "Enregistrer", exact: true });
  await expect(input).toHaveValue(SIRET);
  await input.fill("12345678900002");
  await page.locator('label[for="company-details-keep"]').click();
  await input.fill("123 456 789 00002");
  await expect(keep).toBeChecked();

  const replacement = "98765432100003";
  await input.fill(replacement);
  await expect(keep).not.toBeChecked();
  await page.locator("#urgent-contact-phone").focus();
  await save.click();
  const error = page.getByText(/Indiquez si les informations de l'entreprise/u);
  await expect(error).toBeInViewport();
  await expect(keep).toBeFocused();
  await expect(keep).not.toBeChecked();
  await expect(keep).toHaveAccessibleDescription(/Indiquez si les informations/u);
  expect(await db("entreprise").pluck("siret")).toEqual([SIRET]);

  await page.keyboard.press("ArrowDown");
  await expect(reset).toBeChecked();
  await expect(error).toHaveCount(0);
  await input.fill(SIRET);
  await expect(reset).toHaveCount(0);
  await input.fill(replacement);
  await expect(reset).not.toBeChecked();
  await page.locator('label[for="company-details-reset"]').click();
  await save.click();
  await expect(header.getByRole("status")).toHaveText("Dossier enregistré");
  expect(await db("entreprise").where({ siret: replacement }).pluck("legal_name")).toEqual([null]);
  await page.reload();
  await expect(input).toHaveValue(replacement);
  await expect(keep).toHaveCount(0);
});

test("save points to the invalid SIRET before asking about company details", async ({ page }) => {
  const input = page.locator("#legal-siret");
  const error = page.locator("#company-details-error");
  const save = page
    .locator("header.sticky")
    .getByRole("button", { name: "Enregistrer", exact: true });
  await input.fill("1234");
  await save.click();
  await expect(input).toBeFocused();
  await expect(error).toHaveCount(0);

  await input.fill("98765432100003");
  await error.evaluate((element) => element.scrollIntoView({ block: "start" }));
  await save.click();
  await expect(page.locator("#company-details-keep")).toBeFocused();
  const tabs = page.getByRole("tablist", { name: "Administration du dossier" });
  const bottom = await tabs.evaluate((element) => element.getBoundingClientRect().bottom);
  expect(
    await error.evaluate((element) => element.getBoundingClientRect().top),
  ).toBeGreaterThanOrEqual(bottom);
  await expect(error).toBeInViewport({ ratio: 1 });
});

for (const revert of [true, false]) {
  const action = revert ? "restoring the submitted SIRET" : "choosing a third SIRET";
  test(action + " during a save leaves no stale company choice", async ({ page }) => {
    const input = page.locator("#legal-siret");
    const header = page.locator("header.sticky");
    const save = header.getByRole("button", { name: "Enregistrer", exact: true });
    const replacement = "98765432100003";
    await input.fill(replacement);
    await page.locator('label[for="company-details-reset"]').click();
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
      await request;
      await input.fill("98765432100004");
      if (revert) await input.fill(replacement);
      else await page.locator('label[for="company-details-keep"]').click();
    } finally {
      release.resolve();
    }
    const reminder = page.getByText(/Vos dernières modifications ne sont pas enregistrées/u);
    if (revert) {
      await expect(header.getByRole("status")).toHaveText("Dossier enregistré");
      await expect(reminder).toHaveCount(0);
    } else {
      await expect(reminder).toBeVisible();
      await expect(input).toHaveValue("98765432100004");
      await expect(page.locator("#company-details-keep")).not.toBeChecked();
      await save.click();
      await expect(page.getByText(/Indiquez si les informations de l'entreprise/u)).toBeVisible();
    }
  });
}
