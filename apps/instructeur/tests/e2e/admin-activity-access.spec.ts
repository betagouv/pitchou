import { AUTRE_ACTIVITE_CODE } from "@pitchou/common/activiteCodes.ts";
import { changeAssignments, changeDossierAccess } from "@pitchou/server/dossierRouting.ts";
import {
  createDossier,
  createGroupeInstructeurs,
  createInstructeurWithCapToGroup,
} from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { chooseInSelect } from "../helpers/select.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

for (const scenario of ["success", "label unavailable", "access retry"]) {
  test(`a late activity rename refreshes dossier access and preserves drafts (${scenario})`, async ({
    page,
    db,
    loginAs,
  }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    const previous = await createGroupeInstructeurs(db, { name: "Autres activités" });
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    const code = "test-acces-solaire";
    const label = "Nouveau parc solaire";
    const endpoint = E2E_ADMIN_BASE_URL + "/api/activites/" + code;
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<boolean>();
    await page.route(endpoint, async (route) => {
      started.resolve();
      if (await release.promise) await route.continue();
      else await route.abort();
    });
    await changeAssignments(
      db,
      async (trx) => {
        await trx("activite").insert({ code, label: "Solaire test", groupe_code: "energie" });
        await trx("activite_label").insert({
          label,
          activite_code: AUTRE_ACTIVITE_CODE,
          needs_review: true,
        });
        await trx("group_routing_rule").insert([
          { groupe_instructeurs: admin.groupeId, activites: [code] },
          { groupe_instructeurs: previous.id, activites: [AUTRE_ACTIVITE_CODE] },
        ]);
      },
      { silent: true },
    );
    try {
      const dossier = await createDossier(db, {
        source: "pitchou",
        demarche_number: null,
        main_activite: label,
        primary_department: "75",
      });
      await changeDossierAccess(db, (trx) =>
        trx("dossier_user_access").insert({
          dossier: dossier.id,
          user_id: admin.id,
          access_level: "read",
        }),
      );
      await loginAs(admin.codeAcces);
      const url = E2E_ADMIN_BASE_URL + "/dossiers/" + dossier.id;
      await page.goto(url);
      await page.getByRole("link", { name: "Activités", exact: true }).click();
      await page.getByRole("button", { name: "Modifier l'activité « Solaire test »" }).click();
      await page.locator("#edit-activite-label").fill(label);
      await page.getByRole("button", { name: "Renommer" }).click();
      await started.promise;
      await page.goBack();
      const draft = page.locator("#project-name");
      await draft.fill("Brouillon Rhône");
      await page.getByRole("tab", { name: "Accès au dossier" }).click();
      const groups = page.getByRole("region", { name: "Affectations aux groupes instructeurs" });
      const oldRow = groups.getByRole("article", { name: previous.name });
      await expect(oldRow).toContainText("Instruction");
      const add = groups.getByRole("form", { name: "Ajouter un groupe" });
      if (scenario === "success") {
        await oldRow.getByRole("button", { name: /Modifier l'affectation/u }).click();
        await chooseInSelect(oldRow.getByRole("combobox"), "Inclure manuellement");
        await groups.getByRole("button", { name: "Ajouter un groupe" }).click();
        await add.getByRole("combobox").click();
        await page.getByRole("option", { name: "Groupe de test", exact: true }).click();
      }
      const person = page.getByRole("article", { name: `Accès de ${admin.email}` });
      await expect(person).toContainText("Lecture complète");
      await expect(person).not.toContainText("Accès effectif : Instruction");
      if (scenario === "label unavailable") {
        await page.route(E2E_ADMIN_BASE_URL + "/api/activites", (route) =>
          route.fulfill({ status: 503 }),
        );
      } else if (scenario === "access retry") {
        await page.route(
          `${E2E_ADMIN_BASE_URL}/api/dossiers/${dossier.id}/affectations`,
          (route) => route.fulfill({ status: 503 }),
          { times: 1 },
        );
      }
      const saved = page.waitForResponse(endpoint);
      release.resolve(true);
      expect((await saved).ok()).toBe(true);
      expect(
        await db("edge_groupe_instructeurs__dossier")
          .where({ dossier: dossier.id })
          .pluck("groupe_instructeurs"),
      ).toEqual([admin.groupeId]);
      if (scenario === "access retry") {
        await expect(page.getByText("Impossible d'actualiser les accès au dossier.")).toBeVisible();
        await page.getByRole("button", { name: "Réessayer" }).click();
      }
      const row = groups.getByRole("article", { name: "Groupe de test" });
      await expect(row).toBeVisible();
      if (scenario === "success") {
        await expect(oldRow).toContainText("Aucun accès");
        await expect(oldRow.getByRole("combobox")).toContainText("Inclure manuellement");
        await expect(add.getByRole("button", { name: "Ajouter le groupe" })).toBeDisabled();
        await oldRow.getByRole("button", { name: "Annuler" }).click();
      }
      await expect(oldRow).toHaveCount(0);
      await expect(person).toContainText("Accès effectif : Instruction");
      await row.locator("summary").click();
      await expect(row.locator("dd")).toHaveText(scenario === "label unavailable" ? code : label);
      await page.getByRole("tab", { name: "Dossier", exact: true }).click();
      await expect(draft).toHaveValue("Brouillon Rhône");
      await expect(page).toHaveURL(url);
    } finally {
      release.resolve(false);
      await changeAssignments(
        db,
        async (trx) => {
          await trx("group_routing_rule")
            .whereIn("groupe_instructeurs", [admin.groupeId, previous.id])
            .delete();
          await trx("activite_label").where({ label }).delete();
          await trx("activite").where({ code }).delete();
        },
        { silent: true },
      );
    }
  });
}
