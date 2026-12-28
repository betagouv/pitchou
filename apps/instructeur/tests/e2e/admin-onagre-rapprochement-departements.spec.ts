import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

test("the Onagre reconciliation list shows and filters projects by departement", async ({
  page,
  db,
  loginAs,
}) => {
  const administrator = await createInstructeurWithCapToGroup(db, { email: "admin@example.org" });
  await db("auth_permission_bundle").insert({
    user_id: administrator.id,
    bundle: "administrateur",
  });
  await db("onagre_rapprochement_projet").insert([
    { onagre_projet_id: "300", nom: "Parc éolien du Var" },
    { onagre_projet_id: "301", nom: "Carrière sans lieu" },
  ]);
  await db("onagre_rapprochement_demande").insert([
    {
      onagre_demande_id: "300-1",
      onagre_projet_id: "300",
      infos: JSON.stringify({ departements: ["83", "13"] }),
    },
    { onagre_demande_id: "301-1", onagre_projet_id: "301" },
  ]);

  await loginAs(administrator.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/rapprochement-onagre");
  const varRow = page.getByRole("row", { name: /Parc éolien du Var/u });
  const sansRow = page.getByRole("row", { name: /Carrière sans lieu/u });
  await expect(varRow).toContainText("13 - Bouches-du-Rhône, 83 - Var");
  await expect(sansRow).toContainText("Non renseigné");

  const departement = page.getByRole("combobox", { name: /Département/u });
  await departement.click();
  await page.getByRole("searchbox").last().fill("Var");
  await page.getByRole("option", { name: "83 - Var (1)", exact: true }).click();
  await expect(varRow).toBeVisible();
  await expect(sansRow).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Tous/u })).toContainText("1");

  await departement.click();
  await page.getByRole("option", { name: "Département non renseigné (1)", exact: true }).click();
  await expect(sansRow).toBeVisible();
  await expect(varRow).toHaveCount(0);
});
