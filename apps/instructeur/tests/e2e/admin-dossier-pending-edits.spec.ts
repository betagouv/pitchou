import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

test("a delayed dossier save only confirms the submitted edits", async ({ page, db, loginAs }) => {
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
  const name = page.locator("#project-name");
  await name.fill("Projet Loire");

  const header = page.locator("header.sticky");
  const save = header.getByRole("button", { name: "Enregistrer", exact: true });
  const feedback = header.getByRole("status");
  const endpoint = E2E_ADMIN_BASE_URL + "/api/dossiers/" + dossier.id;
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
    expect((await request).postDataJSON().columns.name).toBe("Projet Loire");
    await name.fill("Projet Seine");
  } finally {
    release.resolve();
  }

  await expect(save).toBeEnabled();
  expect(await db("dossier").where({ id: dossier.id }).pluck("name")).toEqual(["Projet Loire"]);
  await expect(name).toHaveValue("Projet Seine");
  expect(await feedback.textContent()).not.toContain("Dossier enregistré");
  const reminder = page.getByText(/Vos dernières modifications ne sont pas enregistrées/u);
  await expect(reminder).toBeInViewport();
  await name.fill("Projet Loire");
  await expect(reminder).toHaveCount(0);
  await name.fill("Projet Seine");
  await expect(reminder).toBeInViewport();

  await save.click();
  await expect(feedback).toHaveText("Dossier enregistré");
  await expect(reminder).toHaveCount(0);

  // A new, invalid submission must clear the previous success before its timer expires.
  const lastName = page.locator("#physical-last-name");
  await lastName.clear();
  await save.click();
  await expect(lastName).toBeFocused();
  expect(await feedback.textContent()).not.toContain("Dossier enregistré");
  await page.reload();
  await expect(name).toHaveValue("Projet Seine");
  await expect(lastName).toHaveValue("Martin");
});
