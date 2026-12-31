import { AUTRE_ACTIVITE_CODE } from "@pitchou/common/activiteCodes.ts";
import { changeAssignments } from "@pitchou/server/dossierRouting.ts";
import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { chooseInSelect } from "../helpers/select.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

for (const destination of ["dashboard", "dossiers"]) {
  test(`a late activity review refreshes the ${destination} after Back`, async ({
    page,
    db,
    loginAs,
  }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    const label = "Nouveau libellé à vérifier";
    const solar = "Production énergie renouvelable - Photovoltaïque";
    const reassign = destination === "dossiers";
    const url = E2E_ADMIN_BASE_URL + (reassign ? "/dossiers" : "/");
    const endpoint = E2E_ADMIN_BASE_URL + "/api/activites/labels";
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    await page.route(endpoint, async (route) => {
      started.resolve();
      await release.promise;
      await route.continue();
    });
    await changeAssignments(
      db,
      (trx) =>
        trx("activite_label").insert({
          label,
          activite_code: AUTRE_ACTIVITE_CODE,
          needs_review: true,
        }),
      { silent: true },
    );
    try {
      if (reassign) {
        await changeAssignments(db, (trx) =>
          trx("group_routing_rule").insert({
            groupe_instructeurs: admin.groupeId,
            activites: ["energie-photovoltaique"],
          }),
        );
        await createDossier(db, { name: "Projet solaire", main_activite: label });
      }
      await loginAs(admin.codeAcces);
      await page.goto(url);
      const alert = page.getByRole("link", { name: /Libellés d'activité à vérifier/u });
      const card = page.getByRole("listitem").filter({ hasText: "Projet solaire" });
      const warning = page.locator("#unmatched-dossiers");
      const draft = page.locator("#new-dossier-name");
      if (reassign) await page.getByRole("link", { name: "Activités", exact: true }).click();
      else await alert.click();
      await page.getByRole("button", { name: /libellé.*détecté/u }).click();
      await page.getByRole("button", { name: "Passer en revue" }).click();
      if (reassign) {
        await chooseInSelect(
          page.getByRole("combobox", { name: `Activité de rattachement pour « ${label} »` }),
          solar,
        );
      } else {
        await page.getByRole("button", { name: /Accepter le rattachement/u }).click();
      }
      await started.promise;
      await page.goBack();
      if (reassign) {
        await expect(card).toContainText(label);
        await expect(warning).toContainText("Projet solaire");
        await page.getByRole("button", { name: "Créer un dossier", exact: true }).click();
        await draft.fill("Brouillon Rhône");
      } else {
        await expect(alert).toBeVisible();
      }
      const saved = page.waitForResponse(endpoint);
      release.resolve();
      expect((await saved).ok()).toBe(true);
      expect(await db("activite_label").where({ label }).pluck("needs_review")).toEqual([false]);
      if (reassign) {
        await expect(card).toContainText(solar);
        await expect(card).toContainText("Groupe de test");
        await expect(warning).toHaveCount(0);
        await expect(draft).toHaveValue("Brouillon Rhône");
      } else {
        await expect(alert).toHaveCount(0);
        await expect(page.getByRole("region", { name: "À votre attention" })).toBeVisible();
      }
      await expect(page).toHaveURL(url);
    } finally {
      release.resolve();
      await changeAssignments(db, (trx) => trx("activite_label").where({ label }).delete(), {
        silent: true,
      });
    }
  });
}
