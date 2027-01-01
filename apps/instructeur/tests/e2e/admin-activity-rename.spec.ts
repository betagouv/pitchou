import { changeAssignments } from "@pitchou/server/dossierRouting.ts";
import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

for (const scenario of ["untouched", "new draft", "reload failure", "rename rejected"]) {
  test(`reopening an activity during a rename keeps the right name (${scenario})`, async ({
    page,
    db,
    loginAs,
  }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    const code = "test-renommage";
    const original = "Parc pilote";
    const saved = "Parc solaire pilote";
    const next = "Parc solaire régional";
    const rejected = scenario === "rename rejected";
    const hasDraft = scenario === "new draft" || rejected;
    const endpoint = E2E_ADMIN_BASE_URL + "/api/activites/" + code;
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<boolean>();
    await page.route(
      endpoint,
      async (route) => {
        started.resolve();
        if (!(await release.promise)) return route.abort();
        if (rejected) return route.fulfill({ status: 409, body: "Nom déjà utilisé" });
        await route.continue();
      },
      { times: 1 },
    );
    await db("activite").insert({ code, label: original, groupe_code: "energie" });
    try {
      await loginAs(admin.codeAcces);
      await page.goto(E2E_ADMIN_BASE_URL + "/activites");
      const open = page.getByRole("button", { name: `Modifier l'activité « ${original} »` });
      const field = page.locator("#edit-activite-label");
      const rename = page.getByRole("button", { name: "Renommer", exact: true });
      const feedback = page.locator("header.sticky").getByRole("status");
      await open.click();
      await field.fill(saved);
      await rename.click();
      await started.promise;
      await expect(field).toBeDisabled();
      await page.keyboard.press("Escape");
      await open.click();
      if (hasDraft) {
        await field.fill(next);
        await expect(rename).toBeDisabled();
      }
      if (scenario === "reload failure") {
        await page.route(
          E2E_ADMIN_BASE_URL + "/api/activites",
          (route) => route.fulfill({ status: 503 }),
          { times: 1 },
        );
      }
      const reload =
        scenario === "reload failure"
          ? page.waitForResponse(E2E_ADMIN_BASE_URL + "/api/activites")
          : null;
      const response = page.waitForResponse(endpoint);
      release.resolve(true);
      expect((await response).status()).toBe(rejected ? 409 : 200);
      if (reload) expect((await reload).status()).toBe(503);
      await expect(page.locator("form:has(#edit-activite-label)")).toHaveAttribute(
        "aria-busy",
        "false",
      );
      await expect(
        page.getByRole("button", {
          name: `Modifier l'activité « ${rejected ? original : saved} »`,
        }),
      ).toBeVisible();
      await expect(field).toHaveValue(hasDraft ? next : saved);
      await expect(page.getByText(/Nom déjà utilisé/u)).toHaveCount(0);
      expect((await feedback.innerText()).trim()).toBe("");
      if (hasDraft) {
        await rename.click();
        await expect(feedback).toHaveText("Modifications enregistrées");
      }
      await expect(rename).toBeDisabled();
      expect(await db("activite").where({ code }).pluck("label")).toEqual([
        hasDraft ? next : saved,
      ]);
    } finally {
      release.resolve(false);
      await changeAssignments(
        db,
        async (trx) => {
          await trx("activite_label").where({ activite_code: code }).delete();
          await trx("activite").where({ code }).delete();
        },
        { silent: true },
      );
    }
  });
}
