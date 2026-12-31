import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

for (const action of ["deletion", "addition", "addition with a failed picker refresh"]) {
  test(`a late species ${action} preserves the next dialog`, async ({ page, db, loginAs }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    const removing = action === "deletion";
    const failRefresh = action === "addition with a failed picker refresh";
    const first = {
      cd_ref: "900001",
      classification: "oiseau",
      noms_scientifiques: ["Hirundo rustica"],
    };
    await db("espece_protegee_modification").insert({
      cd_ref: "900002",
      classification: "oiseau",
      noms_scientifiques: ["Delichon urbicum"],
    });
    if (removing) await db("espece_protegee_modification").insert(first);
    else
      await db("espece_taxref").insert({
        cd_ref: first.cd_ref,
        cd_nom: first.cd_ref,
        lb_nom: first.noms_scientifiques[0],
        regne: "Animalia",
        classe: "Aves",
      });
    await loginAs(admin.codeAcces);
    await page.goto(E2E_ADMIN_BASE_URL + "/especes-protegees");
    const list = page.getByRole("region", { name: "Espèces protégées", exact: true });
    const row = list.getByRole("button", { name: /Hirundo rustica/u });
    const add = page.getByRole("button", { name: "Ajouter une espèce", exact: true });
    const dialog = page.getByRole("dialog");
    const name = dialog.getByRole("textbox", { name: "Nom 1" });
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    await page.route("**/api/especes-protegees/modifications/900001", async (route) => {
      started.resolve();
      await release.promise;
      await route.continue();
    });
    try {
      if (removing) {
        await row.click();
        await dialog.getByRole("button", { name: "Supprimer la modification" }).click();
        await dialog.getByRole("button", { name: "Confirmer la suppression" }).click();
      } else {
        await add.click();
        await dialog.getByRole("button", { name: /Ajouter une nouvelle espèce/u }).click();
        await dialog.getByRole("button", { name: /Hirundo rustica/u }).click();
      }
      await started.promise;
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      if (removing) {
        await list.getByRole("button", { name: /Delichon urbicum/u }).click();
        await dialog
          .locator(".field")
          .filter({ hasText: "Noms scientifiques" })
          .getByRole("button", { name: "Modifier ce champ" })
          .click();
        await name.fill("Brouillon");
      } else {
        await add.click();
        await expect(dialog.getByText(/parmi les 1 et la modifier/u)).toBeVisible();
        if (failRefresh) {
          await dialog.getByRole("button", { name: /Modifier une espèce protégée/u }).click();
          await dialog.getByRole("searchbox").fill("Delichon");
          await page.route("**/api/especes-protegees", (route) => route.fulfill({ status: 503 }));
        } else {
          await dialog.getByRole("button", { name: /Ajouter une nouvelle espèce/u }).click();
          await expect(dialog.getByRole("button", { name: /Hirundo rustica/u })).toBeVisible();
        }
      }
      release.resolve();
      await expect(row).toHaveCount(removing ? 0 : 1);
      const feedback = page.locator("header.sticky").getByRole("status");
      expect((await feedback.innerText()).trim()).toBe("");
      if (removing) {
        await expect(name).toHaveValue("Brouillon");
      } else if (failRefresh) {
        await expect(dialog.getByRole("alert")).toContainText("503");
        await expect(dialog.getByRole("searchbox")).toHaveValue("Delichon");
      } else {
        await expect(dialog.getByText("Déjà une espèce protégée")).toBeVisible();
      }
    } finally {
      release.resolve();
    }
  });
}

test("the active TAXREF selection opens its editor and deletion closes it", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  await db("espece_taxref").insert({
    cd_ref: "900001",
    cd_nom: "900001",
    lb_nom: "Hirundo rustica",
    regne: "Animalia",
    classe: "Aves",
  });
  await loginAs(admin.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/especes-protegees");
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Ajouter une espèce", exact: true }).click();
  await dialog.getByRole("button", { name: /Ajouter une nouvelle espèce/u }).click();
  await dialog.getByRole("button", { name: /Hirundo rustica/u }).click();
  await expect(dialog).toHaveAccessibleName(/Modifier Hirundo rustica/u);
  await expect(page.locator("header.sticky").getByRole("status")).toHaveText("Espèce ajoutée");
  await dialog.getByRole("button", { name: "Supprimer la modification" }).click();
  await dialog.getByRole("button", { name: "Confirmer la suppression" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByText("Aucune modification ne correspond à cette recherche."),
  ).toBeVisible();
  expect(await db("espece_protegee_modification").pluck("cd_ref")).toEqual([]);
});
