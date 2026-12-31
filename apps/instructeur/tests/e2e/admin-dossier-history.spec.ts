import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

test("history jumps keep the admin form and access changes on the displayed dossier", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  const reader = await createInstructeurWithCapToGroup(db, {
    email: "lecture@example.org",
    nomGroupe: "Lecteurs",
  });
  const native = { source: "pitchou", demarche_number: null } as const;
  const first = await createDossier(db, { ...native, name: "Projet Loire" });
  await createDossier(db, { ...native, name: "Projet Seine" });
  await loginAs(admin.codeAcces);

  const firstUrl = E2E_ADMIN_BASE_URL + "/dossiers/" + first.id;
  const project = page.locator("#project-name");
  await page.goto(firstUrl);
  await expect(project).toHaveValue("Projet Loire");
  await page.getByRole("link", { name: "Retour", exact: true }).click();
  await page
    .getByRole("listitem")
    .getByRole("link", { name: /Projet Seine/u })
    .click();
  await expect(project).toHaveValue("Projet Seine");
  await project.fill("Brouillon Seine");

  // Jump directly to the other dossier, skipping the list in between.
  await page.evaluate(() => history.go(-2));
  await expect(page).toHaveURL(firstUrl);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Projet Loire");
  await expect.soft(project).toHaveValue("Projet Loire");

  await page.getByRole("tab", { name: "Accès au dossier" }).click();
  const access = page.getByRole("region", { name: "Accès individuels au dossier" });
  await access.getByRole("button", { name: "Ajouter une personne" }).click();
  await access.getByRole("combobox", { name: /^Personne/u }).click();
  await page.getByRole("option", { name: "lecture@example.org", exact: true }).click();
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" && response.url().endsWith("/acces-utilisateurs"),
  );
  await access.getByRole("button", { name: "Accorder l'accès" }).click();
  expect((await saved).ok()).toBe(true);
  expect(await db("dossier_user_access").where({ user_id: reader.id }).pluck("dossier")).toEqual([
    first.id,
  ]);
  await expect(access.getByRole("article", { name: "Accès de lecture@example.org" })).toBeVisible();
});
