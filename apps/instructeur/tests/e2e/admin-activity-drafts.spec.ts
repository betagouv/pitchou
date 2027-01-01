import { changeAssignments } from "@pitchou/server/dossierRouting.ts";
import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { chooseInSelect } from "../helpers/select.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

for (const action of ["activity creation", "group rename", "group color change"]) {
  test(`a late ${action} keeps the next draft open`, async ({ page, db, loginAs }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    const create = action === "activity creation";
    const changeColor = action === "group rename";
    const group = { code: "test-drafts", label: "Groupe temporaire", color: "#eeeeee" };
    const saved = "Projet solaire pilote";
    const endpoint =
      E2E_ADMIN_BASE_URL + "/api/activites" + (create ? "" : "/groupes/" + group.code);
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    await page.route(endpoint, async (route) => {
      if (route.request().method() !== "GET") {
        started.resolve();
        await release.promise;
      }
      await route.continue();
    });
    await db("activite_groupe").insert(group);
    try {
      await loginAs(admin.codeAcces);
      await page.goto(E2E_ADMIN_BASE_URL + "/activites");
      const open = page.getByRole("button", {
        name: create ? "Ajouter une activité" : "Modifier le groupe « Groupe temporaire »",
        exact: true,
      });
      const field = create
        ? page.locator("#add-activite-label")
        : page.getByLabel("Nouveau nom du groupe");
      await open.click();
      await field.fill(saved);
      const color = page.getByLabel("Code hexadécimal de la couleur du groupe");
      if (!create && !changeColor) await color.fill("#123456");
      if (create)
        await chooseInSelect(
          page.getByRole("combobox", { name: "Groupe thématique" }),
          group.label,
        );
      const submit = page.getByRole("button", {
        name: create ? "Créer l'activité" : "Enregistrer",
        exact: true,
      });
      await submit.click();
      await started.promise;
      await expect(field).toBeDisabled();
      await page.getByRole("button", { name: "Annuler", exact: true }).click();
      await open.click();
      if (changeColor) {
        await color.fill("#abcdef");
        await page.route(
          E2E_ADMIN_BASE_URL + "/api/activites",
          (route) => route.fulfill({ status: 503 }),
          { times: 1 },
        );
      } else await field.fill("Brouillon");
      const response = page.waitForResponse(endpoint);
      release.resolve();
      expect((await response).ok()).toBe(true);
      if (create) {
        await expect(
          page.getByRole("button", { name: /Modifier l'activité « Projet solaire pilote »/u }),
        ).toBeVisible();
      } else {
        await expect(submit).toBeEnabled();
        await expect(page.getByRole("region", { name: "Groupe " + saved })).toBeVisible();
      }
      await expect(field).toHaveValue(changeColor ? saved : "Brouillon");
      if (!create) await expect(color).toHaveValue(changeColor ? "#abcdef" : "#123456");
      const feedback = page.locator("header.sticky").getByRole("status");
      expect((await feedback.innerText()).trim()).toBe("");
      if (create)
        await chooseInSelect(
          page.getByRole("combobox", { name: "Groupe thématique" }),
          group.label,
        );
      await submit.click();
      await expect(field).toHaveCount(0);
      await expect(feedback).toHaveText("Modifications enregistrées");
      if (create) {
        await expect(
          page.getByRole("button", { name: "Modifier l'activité « Brouillon »" }),
        ).toBeVisible();
      } else {
        const label = changeColor ? saved : "Brouillon";
        await expect(page.getByRole("heading", { name: label })).toBeVisible();
        expect(await db("activite_groupe").where({ code: group.code }).first()).toMatchObject({
          label,
          color: changeColor ? "#abcdef" : "#123456",
        });
      }
    } finally {
      release.resolve();
      await changeAssignments(
        db,
        async (trx) => {
          await trx("activite_label").whereIn("label", [saved, "Brouillon"]).delete();
          await trx("activite").where({ groupe_code: group.code }).delete();
          await trx("activite_groupe").where({ code: group.code }).delete();
        },
        { silent: true },
      );
    }
  });
}
