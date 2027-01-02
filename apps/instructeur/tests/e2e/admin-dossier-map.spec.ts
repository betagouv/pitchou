import type { Page } from "@playwright/test";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";
import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { fillFullForm } from "../helpers/adminDossierCreation.ts";

test.beforeEach(async ({ db, loginAs }) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  await loginAs(admin.codeAcces);
});

async function startDelayedImport(page: Page) {
  await page.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = async function () {
      if (this.name === "site.gpx") {
        await new Promise((resolve) => {
          window.addEventListener("finish-import", resolve, { once: true });
        });
      }
      return read.call(this);
    };
  });
  const input = page.locator("#creation-project-map");
  await input.setInputFiles({
    name: "site.gpx",
    mimeType: "application/gpx+xml",
    buffer: Buffer.from('<gpx><wpt lat="47" lon="2"/></gpx>'),
  });
  return input;
}

test("dossier creation includes the selected map file", async ({ page, db }) => {
  await fillFullForm(page);
  const input = await startDelayedImport(page);
  const create = page.getByRole("button", { name: "Créer le dossier", exact: true });
  await expect(create).toBeDisabled();
  await expect(page.getByText("Mise à jour de la carte en cours…")).toBeVisible();
  await create.evaluate((button: HTMLButtonElement) => button.form?.requestSubmit());
  await expect(page.locator("#project-name")).toBeEditable();

  // A second import failing must not unblock the first one.
  await input.setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from("{"),
  });
  await expect(page.getByText("Le fichier JSON n'est pas valide.")).toBeVisible();
  await expect(create).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new Event("finish-import")));
  await expect(page.getByText(/Un point situé à 47°, 2°/u)).toBeVisible();
  await expect(create).toBeEnabled();
  const response = page.waitForResponse("**/api/dossiers");
  await create.click();
  const { id } = await (await response).json();
  const dossier = await db("dossier").where({ id }).first("projet_map");
  expect(dossier?.projet_map).toMatchObject({
    features: [{ geometry: { type: "Point", coordinates: [2, 47] } }],
  });
});

test("an earlier save cannot confirm a map import still in progress", async ({ page, db }) => {
  const { id } = await createDossier(db, {
    source: "pitchou",
    demarche_number: null,
    primary_department: "75",
  });
  await page.goto(E2E_ADMIN_BASE_URL + "/dossiers/" + id);
  await page.locator('label[for="demandeur-physical"]').click();
  await page.locator("#physical-last-name").fill("Martin");
  await page.locator("#physical-first-names").fill("Camille");

  const header = page.locator("header.sticky");
  const save = header.getByRole("button", { name: "Enregistrer", exact: true });
  const endpoint = E2E_ADMIN_BASE_URL + "/api/dossiers/" + id;
  const release = Promise.withResolvers<void>();
  await page.route(endpoint, async (route) => {
    await release.promise;
    await route.continue();
  });
  try {
    const request = page.waitForRequest(endpoint);
    await save.click();
    await request;
    await startDelayedImport(page);
  } finally {
    release.resolve();
  }
  await expect(save).toBeDisabled();
  expect(await header.getByRole("status").textContent()).not.toContain("Dossier enregistré");
  await page.evaluate(() => window.dispatchEvent(new Event("finish-import")));
  await expect(
    page.getByText(/Vos dernières modifications ne sont pas enregistrées/u),
  ).toBeVisible();
  await save.click();
  await expect(header.getByRole("status")).toHaveText("Dossier enregistré");
  const dossier = await db("dossier").where({ id }).first("projet_map");
  expect(dossier?.projet_map).toMatchObject({
    features: [{ geometry: { type: "Point", coordinates: [2, 47] } }],
  });
});
