import { changeAssignments } from "@pitchou/server/dossierRouting.ts";
import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { chooseInSelect } from "../helpers/select.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

for (const action of ["move", "reassign", "accept", "rejected review"]) {
  test(`reopening an activity protects a pending assignment (${action})`, async ({
    page,
    db,
    loginAs,
  }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    const code = "test-rattachement";
    const label = "Libellé à rattacher";
    const rejected = action === "rejected review";
    const list = E2E_ADMIN_BASE_URL + "/api/activites";
    const endpoint = list + (action === "move" ? "/" + code : "/labels");
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<boolean>();
    await page.route(
      endpoint,
      async (route) => {
        started.resolve();
        if (!(await release.promise)) return route.abort();
        if (rejected) return route.fulfill({ status: 409, body: "Rattachement refusé" });
        await route.continue();
      },
      { times: 1 },
    );
    await changeAssignments(
      db,
      async (trx) => {
        await trx("activite").insert({ code, label: "Parc pilote", groupe_code: "energie" });
        await trx("activite_label").insert({ label, activite_code: code, needs_review: true });
      },
      { silent: true },
    );
    try {
      await loginAs(admin.codeAcces);
      await page.goto(E2E_ADMIN_BASE_URL + "/activites");
      const open = page.getByRole("button", { name: "Modifier l'activité « Parc pilote »" });
      const group = page.getByRole("combobox", { name: "Groupe thématique" });
      const assignment = page.getByRole("combobox", {
        name: `Activité de rattachement pour « ${label} »`,
      });
      const accept = page.getByRole("button", { name: /Accepter le rattachement/u });
      const field = page.locator("#edit-activite-label");
      const rename = page.getByRole("button", { name: "Renommer", exact: true });
      await open.click();
      if (action === "move") await chooseInSelect(group, "Écologie");
      else if (action === "reassign")
        await chooseInSelect(assignment, "Production énergie renouvelable - Photovoltaïque");
      else await accept.click();
      await started.promise;
      await page.keyboard.press("Escape");
      await open.click();
      await field.fill("Brouillon");
      await expect(group).toBeDisabled();
      await expect(assignment).toBeDisabled();
      await expect(accept).toBeDisabled();
      await expect(rename).toBeDisabled();
      if (action === "move") {
        // Keyboard activation can switch activities without dismissing the dialog first.
        const solar = "Production énergie renouvelable - Photovoltaïque";
        await page.getByRole("button", { name: `Modifier l'activité « ${solar} »` }).press("Enter");
        await expect(field).toHaveValue(solar);
        await expect(group).toBeEnabled();
        await page.keyboard.press("Escape");
        await open.click();
        await expect(group).toBeDisabled();
        await field.fill("Brouillon");
      }
      if (!rejected)
        await page.route(list, (route) => route.fulfill({ status: 503 }), { times: 1 });
      const response = page.waitForResponse(endpoint);
      const reload = rejected ? null : page.waitForResponse(list);
      release.resolve(true);
      expect((await response).status()).toBe(rejected ? 409 : 200);
      if (reload) expect((await reload).status()).toBe(503);
      await expect(rename).toBeEnabled();
      await expect(field).toHaveValue("Brouillon");
      await expect(group).toHaveText(action === "move" ? "Écologie" : "Énergie");
      await expect(page.getByText(/Rattachement refusé/u)).toHaveCount(0);
      expect((await page.locator("header.sticky").getByRole("status").innerText()).trim()).toBe("");
      if (rejected) {
        await accept.click();
        await expect(page.locator("header.sticky").getByRole("status")).toHaveText(
          "Modifications enregistrées",
        );
      }
      if (action === "reassign") await expect(assignment).toHaveCount(0);
      else if (action !== "move") await expect(accept).toHaveCount(0);
      if (action === "move")
        expect(await db("activite").where({ code }).pluck("groupe_code")).toEqual(["ecologie"]);
      expect(
        await db("activite_label").where({ label }).first("activite_code", "needs_review"),
      ).toEqual({
        activite_code: action === "reassign" ? "energie-photovoltaique" : code,
        needs_review: action === "move",
      });
    } finally {
      release.resolve(false);
      await changeAssignments(
        db,
        async (trx) => {
          await trx("activite_label").where({ label }).delete();
          await trx("activite").where({ code }).delete();
        },
        { silent: true },
      );
    }
  });
}
