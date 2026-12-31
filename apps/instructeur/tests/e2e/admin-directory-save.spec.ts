import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

const cases = {
  early: "refreshes the directory when Back finishes before the save commits",
  pending: "respects Back while the dossier list is loading",
  interrupted: "keeps the form disabled when Back interrupts the save redirect",
  same: "does not offer to resubmit after Back returns to an earlier new form",
  stay: "returns to the directory with the saved record and confirmation",
};

for (const editor of ["user", "group"]) {
  for (const [scenario, outcome] of Object.entries(cases)) {
    test(`a delayed ${editor} save ${outcome}`, async ({ page, db, loginAs }) => {
      const admin = await createInstructeurWithCapToGroup(db);
      await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
      await loginAs(admin.codeAcces);
      const user = editor === "user";
      const directory = E2E_ADMIN_BASE_URL + (user ? "/utilisateurs" : "/groupes-instructeurs");
      const dossiers = E2E_ADMIN_BASE_URL + "/dossiers";
      const record = user ? "directory@example.org" : "Service Paris";
      const filtered = user && scenario === "stay";
      await page.goto(dossiers);
      await page
        .getByRole("link", { name: user ? "Utilisateurs" : "Groupes instructeurs", exact: true })
        .click();
      const create = page.getByRole("button", {
        name: user ? "Préparer un compte" : "Créer un groupe",
      });
      if (scenario === "same") {
        await create.click();
        await page.getByRole("button", { name: "Annuler", exact: true }).click();
      }
      if (user) {
        if (filtered) {
          await page
            .getByRole("searchbox", { name: "Rechercher un utilisateur" })
            .fill("directory");
          await expect(page).toHaveURL(directory + "?q=directory");
        }
        await create.click();
        await page.getByLabel("Adresse e-mail professionnelle").fill(record);
        await page.getByLabel("Instructeur", { exact: true }).check();
      } else {
        await create.click();
        await page.getByLabel("Nom du groupe").fill(record);
        await page.getByRole("button", { name: "Vérifier les affectations" }).click();
      }

      const saved = Promise.withResolvers<number>();
      const submitting = Promise.withResolvers<void>();
      const commit = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      const openDirectory = Promise.withResolvers<void>();
      await page.route(directory, async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        submitting.resolve();
        if (scenario === "early") await commit.promise;
        const response = await route.fetch();
        saved.resolve(response.status());
        await release.promise;
        await route.fulfill({ response });
      });
      const feedback = page.locator("header.sticky").getByRole("status");
      try {
        await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
        if (scenario === "early") {
          await submitting.promise;
          await page.goBack();
          await expect(create).toBeVisible();
          commit.resolve();
        }
        expect(await saved.promise).toBe(200);
        const loading = Promise.withResolvers<void>();
        const redirect = Promise.withResolvers<void>();
        if (scenario === "interrupted" || scenario === "same") {
          await page.route(directory + "/__data.json*", async (route) => {
            redirect.resolve();
            await openDirectory.promise;
            await route.continue();
          });
        }
        if (scenario === "pending" || scenario === "interrupted") {
          await page.route("**/dossiers/__data.json*", async (route) => {
            loading.resolve();
            await resume.promise;
            await route.continue();
          });
        }
        if (scenario === "pending") {
          await page.evaluate(() => history.go(-2));
          await loading.promise;
        }
        const response = page.waitForResponse(directory);
        release.resolve();
        await (await response).finished();
        if (scenario === "interrupted" || scenario === "same") {
          await redirect.promise;
          await page.evaluate(
            () =>
              new Promise<void>((resolve) => {
                window.addEventListener("popstate", () => resolve(), { once: true });
                history.go(-2);
              }),
          );
          if (scenario === "interrupted") await loading.promise;
          const result = page.waitForResponse(directory + "/__data.json*");
          openDirectory.resolve();
          await (await result).finished();
        }
        if (scenario === "same") {
          await expect(
            page.getByLabel(user ? "Adresse e-mail professionnelle" : "Nom du groupe"),
          ).toHaveValue("");
          await expect(page.getByRole("button", { name: "Annuler", exact: true })).toBeEnabled();
        } else if (scenario === "stay" || scenario === "early") {
          await expect(page).toHaveURL(filtered ? directory + "?q=directory" : directory);
          if (scenario === "stay")
            await expect(feedback).toHaveText(
              user ? "Utilisateur enregistré" : "Groupe enregistré",
            );
          await expect(
            page.getByRole("button", { name: "Modifier " + record, exact: true }),
          ).toBeVisible();
        } else {
          await expect(
            page.getByRole("button", { name: "Enregistrement…", exact: true }),
          ).toBeDisabled();
          resume.resolve();
          await expect(
            page.getByRole("button", { name: "Créer un dossier", exact: true }),
          ).toBeVisible();
          await expect(page).toHaveURL(dossiers);
          expect((await feedback.innerText()).trim()).toBe("");
        }
        const rows = user
          ? await db("auth_user").where({ email: record })
          : await db("groupe_instructeurs").where({ name: record });
        expect(rows).toHaveLength(1);
      } finally {
        commit.resolve();
        openDirectory.resolve();
        release.resolve();
        resume.resolve();
      }
    });
  }
}
