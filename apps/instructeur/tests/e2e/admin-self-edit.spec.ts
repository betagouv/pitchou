import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

for (const draft of ["dossier", "user"]) {
  test(`leaving a self-edit updates permissions without replacing a ${draft} draft`, async ({
    page,
    db,
    loginAs,
  }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    await db("auth_permission").insert({ user_id: admin.id, permission: "admin:api:manage" });
    await loginAs(admin.codeAcces);
    const users = E2E_ADMIN_BASE_URL + "/utilisateurs";
    const user = draft === "user";
    await page.goto(user ? users + "/nouveau" : E2E_ADMIN_BASE_URL + "/dossiers/nouveau");
    const api = page.getByRole("link", { name: "Intégrations API" });
    await expect(api).toBeVisible();
    await page.getByRole("link", { name: "Utilisateurs", exact: true }).click();
    await page.getByRole("button", { name: "Modifier " + admin.email, exact: true }).click();
    await page.getByRole("tab", { name: "Permissions personnalisées" }).click();
    await page.getByRole("combobox", { name: /Gérer les intégrations/u }).click();
    await page.getByRole("option", { name: "Refuser" }).click();
    await page.getByRole("combobox", { name: /Gérer les groupes/u }).click();
    await page.getByRole("option", { name: "Refuser" }).click();
    const started = Promise.withResolvers<void>();
    const commit = Promise.withResolvers<void>();
    await page.route(users, async (route) => {
      started.resolve();
      await commit.promise;
      await route.continue();
    });
    try {
      await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
      await started.promise;
      await page.evaluate(() => history.go(-2));
      const field = user
        ? page.getByLabel("Adresse e-mail professionnelle")
        : page.locator("#project-name");
      const value = user ? "draft@example.org" : "Projet à conserver";
      await field.fill(value);
      const groups = page.locator('input[name="updateGroups"]');
      if (user) await expect(groups).toHaveCount(1);
      const saved = page.waitForResponse(users);
      commit.resolve();
      expect((await saved).status()).toBe(200);
      await expect(api).toHaveCount(0);
      await expect(field).toHaveValue(value);
      if (user) {
        await expect(groups).toHaveCount(0);
        await page.getByLabel("Instructeur", { exact: true }).check();
        await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
        await expect(page).toHaveURL(users);
        await expect(
          page.getByRole("button", { name: "Modifier " + value, exact: true }),
        ).toBeVisible();
      }
    } finally {
      commit.resolve();
    }
  });
}
