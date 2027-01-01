import { AUTRE_ACTIVITE_CODE } from "@pitchou/common/activiteCodes.ts";
import { changeAssignments } from "@pitchou/server/dossierRouting.ts";
import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { chooseInSelect } from "../helpers/select.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

for (const [action, destination, path] of [
  ["accept", "dashboard", "/labels"],
  ["reassign", "dossiers", "/labels"],
  ["create", "dashboard", ""],
  ["rename", "dossiers", "/test-solaire"],
] as const) {
  test(`a late activity save (${action}) refreshes the ${destination} after Back`, async ({
    page,
    db,
    loginAs,
  }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    const label = "Nouveau libellé à vérifier";
    const solar = "Production énergie renouvelable - Photovoltaïque";
    const showDossiers = destination === "dossiers";
    const url = E2E_ADMIN_BASE_URL + (showDossiers ? "/dossiers" : "/");
    const endpoint = E2E_ADMIN_BASE_URL + "/api/activites" + path;
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<boolean>();
    await page.route(endpoint, async (route) => {
      if (route.request().method() === "GET") return route.continue();
      started.resolve();
      if (await release.promise) await route.continue();
      else await route.abort();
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
      if (action === "rename") {
        await db("activite").insert({
          code: "test-solaire",
          label: "Solaire test",
          groupe_code: "energie",
        });
      }
      if (showDossiers) {
        await changeAssignments(db, (trx) =>
          trx("group_routing_rule").insert({
            groupe_instructeurs: admin.groupeId,
            activites: [action === "rename" ? "test-solaire" : "energie-photovoltaique"],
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
      if (showDossiers) await page.getByRole("link", { name: "Activités", exact: true }).click();
      else await alert.click();
      if (action === "create") {
        await page.getByRole("button", { name: "Ajouter une activité", exact: true }).click();
        await page.locator("#add-activite-label").fill(label);
        await chooseInSelect(page.getByRole("combobox", { name: "Groupe thématique" }), "Énergie");
        await page.getByRole("button", { name: "Créer l'activité" }).click();
      } else if (action === "rename") {
        await page.getByRole("button", { name: "Modifier l'activité « Solaire test »" }).click();
        await page.locator("#edit-activite-label").fill(label);
        await page.getByRole("button", { name: "Renommer" }).click();
      } else {
        await page.getByRole("button", { name: /libellé.*détecté/u }).click();
        await page.getByRole("button", { name: "Passer en revue" }).click();
        if (action === "reassign") {
          await chooseInSelect(
            page.getByRole("combobox", { name: `Activité de rattachement pour « ${label} »` }),
            solar,
          );
        } else {
          await page.getByRole("button", { name: /Accepter le rattachement/u }).click();
        }
      }
      await started.promise;
      await page.goBack();
      if (showDossiers) {
        await expect(card).toContainText(label);
        await expect(warning).toContainText("Projet solaire");
        await page.getByRole("button", { name: "Créer un dossier", exact: true }).click();
        await draft.fill("Brouillon Rhône");
      } else {
        await expect(alert).toBeVisible();
      }
      const saved = page.waitForResponse(endpoint);
      release.resolve(true);
      expect((await saved).ok()).toBe(true);
      expect(await db("activite_label").where({ label }).pluck("needs_review")).toEqual([false]);
      if (showDossiers) {
        await expect(card).toContainText(action === "rename" ? label : solar);
        await expect(card).toContainText("Groupe de test");
        await expect(warning).toHaveCount(0);
        await expect(draft).toHaveValue("Brouillon Rhône");
      } else {
        await expect(alert).toHaveCount(0);
        await expect(page.getByRole("region", { name: "À votre attention" })).toBeVisible();
      }
      await expect(page).toHaveURL(url);
    } finally {
      // A paused creation must not recreate reference data after cleanup on failure.
      release.resolve(false);
      await changeAssignments(
        db,
        async (trx) => {
          await trx("activite_label").where({ label }).delete();
          if (action === "create") await trx("activite").where({ label }).delete();
          if (action === "rename") await trx("activite").where({ code: "test-solaire" }).delete();
        },
        { silent: true },
      );
    }
  });
}
