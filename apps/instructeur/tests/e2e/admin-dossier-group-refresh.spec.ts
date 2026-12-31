import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

for (const [scenario, outcome] of Object.entries({
  draft: "refreshes assignments and filters without losing a dossier draft",
  pagination: "returns to the last available page of unassigned dossiers",
})) {
  test(`a late group save ${outcome}`, async ({ page, db, loginAs }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    const dossier = await createDossier(db, {
      name: "Projet parisien",
      source: "pitchou",
      demarche_number: null,
      primary_department: "75",
    });
    const paginated = scenario === "pagination";
    if (paginated) {
      await db.raw(
        "insert into dossier(name,source) select 'Projet parisien bis '||n, 'onagre' from generate_series(1,50) n",
      );
    }
    await loginAs(admin.codeAcces);
    const dossiers = E2E_ADMIN_BASE_URL + "/dossiers";
    const groups = E2E_ADMIN_BASE_URL + "/groupes-instructeurs";
    await page.goto(dossiers);
    await page.getByRole("link", { name: "Groupes instructeurs", exact: true }).click();
    await page.getByRole("button", { name: "Créer un groupe" }).click();
    await page.getByLabel("Nom du groupe").fill("Service Paris");
    await page.getByRole("tab", { name: /Règles/u }).click();
    await page.getByRole("button", { name: "Ajouter une règle" }).click();
    await page.getByRole("combobox", { name: "Ajouter un critère à la règle 1" }).click();
    await page.getByRole("option", { name: "Département principal", exact: true }).click();
    await page.getByRole("button", { name: "Sélectionner des départements" }).click();
    await page.getByText("75 - Paris", { exact: true }).click();
    await page.getByRole("button", { name: "75 - Paris", exact: true }).click();
    await page.getByRole("button", { name: "Vérifier les affectations" }).click();

    const started = Promise.withResolvers<void>();
    const commit = Promise.withResolvers<void>();
    await page.route(groups, async (route) => {
      started.resolve();
      await commit.promise;
      await route.continue();
    });
    try {
      await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
      await started.promise;
      await page.evaluate(() => history.go(-2));
      const warning = page.locator("#unmatched-dossiers");
      const card = page
        .getByRole("listitem")
        .filter({ has: page.getByText("Projet parisien", { exact: true }) });
      await expect(warning).toContainText("Projet parisien");
      const search = page.getByRole("searchbox", { name: "Rechercher un dossier" });
      const results = page.waitForResponse("**/api/dossiers?*search=parisien*");
      await search.fill("parisien");
      await results;
      await expect(card).toContainText("Groupe à réattribuer");
      await page.getByRole("button", { name: /^Filtrer/u }).click();
      const filter = page.getByRole("combobox", { name: /Groupe instructeur/u });
      await expect(filter).toBeEnabled();
      const filtered = page.waitForResponse(
        paginated ? "**/api/dossiers?*groupe=none*" : "**/api/dossiers?*source=pitchou*",
      );
      if (paginated) {
        await filter.click();
        await page.getByRole("option", { name: "Aucun groupe", exact: true }).click();
        await filtered;
        const nav = page.getByRole("navigation", { name: "Pagination", exact: true });
        await nav.getByRole("button", { name: "Page suivante" }).click();
        await expect(page.getByText("Page 2 sur 2", { exact: true })).toBeVisible();
        await expect(
          page.getByRole("listitem").filter({ hasText: "Projet parisien bis" }),
        ).toHaveCount(1);
      } else {
        await page.getByRole("combobox", { name: "Source choisie" }).click();
        await page.getByRole("option", { name: "Créé dans Pitchou", exact: true }).click();
        await filtered;
      }
      await page.getByRole("button", { name: "Créer un dossier", exact: true }).click();
      const draft = page.locator("#new-dossier-name");
      await draft.fill("Projet à conserver");
      const saved = page.waitForResponse(groups);
      const refreshed = page.waitForResponse("**/api/dossiers?*search=parisien*");
      commit.resolve();
      expect((await saved).status()).toBe(200);
      expect(
        await db("edge_groupe_instructeurs__dossier").where({ dossier: dossier.id }),
      ).toHaveLength(1);
      expect(
        new URL((await refreshed).url()).searchParams.get(paginated ? "groupe" : "source"),
      ).toBe(paginated ? "none" : "pitchou");
      if (paginated) {
        await expect(warning.getByRole("heading")).toHaveText("50 dossiers sans groupe");
        await expect(
          page.getByRole("listitem").filter({ hasText: "Projet parisien bis" }),
        ).toHaveCount(50);
      } else {
        await expect(warning).toHaveCount(0);
        await expect(card).toContainText("Service Paris");
      }
      await expect(page).toHaveURL(dossiers);
      await expect(draft).toHaveValue("Projet à conserver");
      await page.getByRole("button", { name: "Annuler", exact: true }).click();
      await expect(search).toHaveValue("parisien");
      await filter.click();
      await expect(page.getByRole("option", { name: "Service Paris" })).toBeVisible();
    } finally {
      commit.resolve();
    }
  });
}
