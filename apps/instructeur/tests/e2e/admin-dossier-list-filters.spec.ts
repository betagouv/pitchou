import {
  attachDossierToGroupe,
  createDossier,
  createGroupeInstructeurs,
  createInstructeurWithCapToGroup,
} from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

test("admin dossier list filters by primary departement and groupe instructeur", async ({
  page,
  db,
  loginAs,
}) => {
  const administrator = await createInstructeurWithCapToGroup(db, { email: "admin@example.org" });
  await db("auth_permission_bundle").insert({
    user_id: administrator.id,
    bundle: "administrateur",
  });
  const groupe = await createGroupeInstructeurs(db, { name: "Groupe Gard" });
  await createDossier(db, { name: "Projet héraultais", primary_department: "34" });
  const gard = await createDossier(db, { name: "Projet gardois", primary_department: "30" });
  await attachDossierToGroupe(db, gard.id, groupe.id);

  await loginAs(administrator.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/dossiers");
  const herault = page.getByRole("listitem").filter({ hasText: "Projet héraultais" });
  const gardois = page.getByRole("listitem").filter({ hasText: "Projet gardois" });
  await expect(herault).toContainText("34 - Hérault");
  await expect(gardois).toContainText("30 - Gard");

  const filter = page.getByRole("button", { name: /^Filtrer/u });
  await filter.click();
  await page.getByRole("combobox", { name: /Département principal/u }).click();
  await page.getByRole("searchbox").last().fill("Hérault");
  await page.getByRole("option", { name: "34 - Hérault", exact: true }).click();
  await expect(herault).toBeVisible();
  await expect(gardois).toHaveCount(0);

  await page.getByRole("combobox", { name: /Département principal/u }).click();
  await page.getByRole("option", { name: "Tous les départements", exact: true }).click();
  await page.getByRole("combobox", { name: /Groupe instructeur/u }).click();
  await page.getByRole("option", { name: "Groupe Gard", exact: true }).click();
  await expect(gardois).toBeVisible();
  await expect(herault).toHaveCount(0);

  await page.getByRole("combobox", { name: /Groupe instructeur/u }).click();
  await page.getByRole("option", { name: "Aucun groupe", exact: true }).click();
  await expect(gardois).toHaveCount(0);
  await expect(filter).toContainText("1");
});
