import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

const scenarios = {
  leave: "a delayed deletion keeps the draft on the next dossier",
  navigating: "a delayed deletion does not interrupt navigation to the user directory",
  stay: "deleting a dossier returns to the list when the admin stays",
};

for (const [scenario, title] of Object.entries(scenarios)) {
  test(title, async ({ page, db, loginAs }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    const native = { source: "pitchou", demarche_number: null } as const;
    const first = await createDossier(db, { ...native, name: "Projet Loire" });
    const second = await createDossier(db, { ...native, name: "Projet Seine" });
    await loginAs(admin.codeAcces);
    const list = E2E_ADMIN_BASE_URL + "/dossiers";
    const endpoint = E2E_ADMIN_BASE_URL + "/api/dossiers/" + first.id;
    const started = Promise.withResolvers<number>();
    const release = Promise.withResolvers<void>();
    const resumeNavigation = Promise.withResolvers<void>();
    await page.route(endpoint, async (route) => {
      if (route.request().method() !== "DELETE") return route.continue();
      const response = await route.fetch();
      started.resolve(response.status());
      await release.promise;
      await route.fulfill({ response });
    });
    const project = page.locator("#project-name");
    const feedback = page.locator("header").getByRole("status");
    try {
      await page.goto(list + "/" + first.id);
      await expect(project).toHaveValue("Projet Loire");
      await page.getByRole("button", { name: "Supprimer ce dossier" }).click();
      const cancel = page.getByRole("button", { name: "Annuler", exact: true });
      await expect(cancel).toBeEnabled();
      await page.getByRole("button", { name: "Confirmer la suppression" }).click();
      expect(await started.promise).toBe(204);
      await expect(cancel).toBeDisabled();
      if (scenario === "navigating") {
        const loading = Promise.withResolvers<void>();
        await page.route("**/utilisateurs/__data.json*", async (route) => {
          loading.resolve();
          await resumeNavigation.promise;
          await route.continue();
        });
        await page.getByRole("link", { name: "Utilisateurs", exact: true }).click();
        await loading.promise;
      } else if (scenario === "leave") {
        await page.getByRole("link", { name: "Retour", exact: true }).click();
        await page
          .getByRole("listitem")
          .getByRole("link", { name: /Projet Seine/u })
          .click();
        await project.fill("Brouillon Seine");
      }
      const deleted = page.waitForResponse(endpoint);
      release.resolve();
      await (await deleted).finished();
      if (scenario === "navigating") {
        await expect(cancel).toBeDisabled();
        resumeNavigation.resolve();
        await expect(page).toHaveURL(E2E_ADMIN_BASE_URL + "/utilisateurs");
        await expect(feedback).toBeEmpty();
      } else if (scenario === "leave") {
        await page.waitForLoadState("networkidle");
        await expect(page).toHaveURL(list + "/" + second.id);
        await expect(project).toHaveValue("Brouillon Seine");
        await expect(feedback).toBeEmpty();
      } else {
        await expect(page).toHaveURL(list);
        await expect(feedback).toHaveText("Dossier supprimé");
      }
      expect(await db("dossier").pluck("id")).toEqual([second.id]);
    } finally {
      release.resolve();
      resumeNavigation.resolve();
    }
  });
}
