import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

for (const [action, navigating] of [
  ["rename", false],
  ["group assignment", false],
  ["rename", true],
  ["group assignment", true],
] as const) {
  const timing = navigating ? "during navigation" : "after opening another draft";
  test(`a dossier ${action} ${timing} refreshes the list`, async ({ page, db, loginAs }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    const dossier = await createDossier(db, {
      name: "Projet Loire",
      source: "pitchou",
      demarche_number: null,
      primary_department: "75",
    });
    await loginAs(admin.codeAcces);
    const list = E2E_ADMIN_BASE_URL + "/dossiers";
    await page.goto(list + "/" + dossier.id);
    const assign = action === "group assignment";
    const detail = E2E_ADMIN_BASE_URL + "/api/dossiers/" + dossier.id;
    const endpoint = detail + (assign ? "/affectations" : "");
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    await page.route(endpoint, async (route) => {
      if (route.request().method() === (assign ? "POST" : "PUT")) {
        started.resolve();
        await release.promise;
      }
      await route.continue();
    });
    try {
      if (assign) {
        await page.getByRole("tab", { name: "Accès au dossier" }).click();
        await page.getByRole("button", { name: "Ajouter un groupe" }).click();
        await page.getByRole("combobox", { name: /^Groupe instructeur/u }).click();
        await page.getByRole("option", { name: "Groupe de test", exact: true }).click();
        await page.getByRole("button", { name: "Ajouter le groupe" }).click();
      } else {
        await page.locator("#project-name").fill("Projet Seine");
        await page.locator('label[for="demandeur-physical"]').click();
        await page.locator("#physical-last-name").fill("Martin");
        await page.locator("#physical-first-names").fill("Camille");
        await page
          .locator("header.sticky")
          .getByRole("button", { name: "Enregistrer", exact: true })
          .click();
      }
      await started.promise;
      const captured = Promise.withResolvers<void>();
      if (navigating) {
        // The list must refresh even if the outgoing detail is no longer available.
        if (assign) await page.route(detail, (route) => route.abort());
        // Hold the list data from before the edit until the write has finished.
        await page.route(
          "**/dossiers/__data.json*",
          async (route) => {
            const response = await route.fetch();
            captured.resolve();
            await resume.promise;
            await route.fulfill({ response });
          },
          { times: 1 },
        );
      }
      await page.getByRole("link", { name: "Retour", exact: true }).click();
      const card = page.getByRole("listitem").filter({ hasText: "Projet" });
      const warning = page.locator("#unmatched-dossiers");
      const draft = page.locator("#new-dossier-name");
      if (navigating) {
        await captured.promise;
      } else {
        await expect(card).toContainText("Projet Loire");
        await expect(card).toContainText("Groupe à réattribuer");
        await expect(warning).toContainText("Projet Loire");
        await page.getByRole("button", { name: "Créer un dossier", exact: true }).click();
        await draft.fill("Brouillon Rhône");
      }
      const saved = page.waitForResponse(endpoint);
      release.resolve();
      const response = await saved;
      expect(response.ok()).toBe(true);
      await response.finished();
      resume.resolve();
      if (assign) {
        expect(
          await db("edge_groupe_instructeurs__dossier")
            .where({ dossier: dossier.id })
            .pluck("groupe_instructeurs"),
        ).toEqual([admin.groupeId]);
        await expect(card).toContainText("Groupe de test");
        await expect(warning).toHaveCount(0);
      } else {
        expect(await db("dossier").where({ id: dossier.id }).pluck("name")).toEqual([
          "Projet Seine",
        ]);
        await expect(warning).toContainText("Projet Seine");
        await expect(card).toContainText("Projet Seine");
      }
      await expect(page).toHaveURL(list);
      if (!navigating) await expect(draft).toHaveValue("Brouillon Rhône");
      await expect(page.locator("header.sticky").getByRole("status")).toBeEmpty();
    } finally {
      release.resolve();
      resume.resolve();
    }
  });
}
