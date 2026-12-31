import {
  attachDossierToGroupe,
  createDossier,
  createInstructeurWithCapToGroup,
} from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { fillFullForm, fillQuickForm } from "../helpers/adminDossierCreation.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

for (const [action, destination] of [
  ["quick creation", "dashboard"],
  ["full creation", "dossier list"],
  ["deletion", "dossier list"],
  ["deletion", "group counts"],
  ["deletion", "group editor"],
]) {
  test(`late dossier ${action} updates the ${destination}`, async ({ page, db, loginAs }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    await loginAs(admin.codeAcces);
    const list = E2E_ADMIN_BASE_URL + "/dossiers";
    const quick = action === "quick creation";
    const deleting = action === "deletion";
    const editingGroup = destination === "group editor";
    const groups = destination === "group counts" || editingGroup;
    let endpoint = E2E_ADMIN_BASE_URL + "/api/dossiers";
    if (deleting) {
      const { id } = await createDossier(db, {
        source: "pitchou",
        demarche_number: null,
        name: "Projet Seine",
      });
      if (groups) await attachDossierToGroupe(db, id, admin.groupeId);
      endpoint += "/" + id;
      await page.goto(list + "/" + id);
      await page.getByRole("button", { name: "Supprimer ce dossier" }).click();
    } else if (quick) {
      endpoint += "/minimal";
      await page.goto(E2E_ADMIN_BASE_URL);
      await page.getByRole("link", { name: "Dossiers", exact: true }).click();
      await fillQuickForm(page);
    } else {
      await fillFullForm(page);
    }

    const started = Promise.withResolvers<void>();
    const commit = Promise.withResolvers<void>();
    await page.route(endpoint, async (route) => {
      if (route.request().method() !== (deleting ? "DELETE" : "POST")) return route.continue();
      started.resolve();
      await commit.promise;
      await route.continue();
    });
    try {
      await page
        .getByRole("button", {
          name: deleting ? "Confirmer la suppression" : "Créer le dossier",
          exact: true,
        })
        .click();
      await started.promise;
      const alert = page.getByRole("link", { name: /Dossiers sans groupe/u });
      const warning = page.locator("#unmatched-dossiers");
      const card = page.getByRole("listitem").filter({ hasText: "Projet Seine" });
      const draft = page.locator("#new-dossier-name");
      const count = page
        .getByRole("button", { name: "Modifier Groupe de test" })
        .locator("td:last-child");
      if (groups) {
        await page.getByRole("link", { name: "Groupes instructeurs", exact: true }).click();
        await expect(count).toHaveText("1");
        if (editingGroup) {
          await page.getByRole("button", { name: "Modifier Groupe de test" }).click();
          await page.getByLabel("Nom du groupe").fill("Brouillon Paris");
          await page.getByRole("tab", { name: "Dossiers 1" }).click();
          await expect(card).toBeVisible();
        }
      } else if (quick) {
        await page.goBack();
        await expect(page.getByRole("region", { name: "À votre attention" })).toBeVisible();
        await expect(alert).toHaveCount(0);
      } else {
        await page.getByRole("link", { name: "Retour", exact: true }).click();
        await expect(page.locator(".list-status")).toHaveText(deleting ? "1 dossier" : "0 dossier");
        await expect(card).toHaveCount(deleting ? 1 : 0);
        await expect(warning).toHaveCount(deleting ? 1 : 0);
        await page.getByRole("button", { name: "Créer un dossier", exact: true }).click();
        await draft.fill("Brouillon Loire");
      }
      const saved = page.waitForResponse(endpoint);
      commit.resolve();
      expect((await saved).status()).toBe(deleting ? 204 : 201);
      expect(await db("dossier").where({ name: "Projet Seine" })).toHaveLength(deleting ? 0 : 1);
      if (editingGroup) {
        await expect(page.getByRole("tab", { name: "Dossiers 0" })).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(page.getByText("Aucun dossier n’est affecté à ce groupe.")).toBeVisible();
        await expect(card).toHaveCount(0);
        await page.getByRole("tab", { name: "Groupe", exact: true }).click();
        await expect(page.getByLabel("Nom du groupe")).toHaveValue("Brouillon Paris");
      } else if (groups) {
        await expect(count).toHaveText("0");
        await expect(page).toHaveURL(E2E_ADMIN_BASE_URL + "/groupes-instructeurs");
      } else if (quick) {
        await expect(alert).toContainText("1");
        await expect(page).toHaveURL(E2E_ADMIN_BASE_URL + "/");
      } else {
        await expect(card).toHaveCount(deleting ? 0 : 1);
        await expect(warning).toHaveCount(deleting ? 0 : 1);
        await expect(draft).toHaveValue("Brouillon Loire");
        await expect(page).toHaveURL(list);
      }
      await expect(page.locator("header.sticky").getByRole("status")).toBeEmpty();
    } finally {
      commit.resolve();
    }
  });
}
