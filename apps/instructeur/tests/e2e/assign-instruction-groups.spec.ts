import { test, expect } from "../fixtures/playwright.ts";
import {
  createInstructeurWithCapToGroup,
  createInstructeurWithDossier,
} from "../factories/index.ts";
import { loginBrowser } from "../helpers/browserAuth.ts";

test("share a dossier by department, keep both drafts and notify the receiving group", async ({
  page,
  db,
}) => {
  const actor = await createInstructeurWithDossier(db, {
    nomGroupe: "DREAL Bretagne",
    dossierNom: "Projet de renaturation",
  });
  const receiver = await createInstructeurWithCapToGroup(db, {
    nomGroupe: "DREAL Pays de la Loire",
  });
  await db("groupe_departement").insert({
    groupe_instructeurs: receiver.groupeId,
    department: "44",
  });
  const dossier = actor.dossier.id;
  await db("notification").insert({
    personne: receiver.id,
    dossier,
    arrival_viewed: true,
    viewed: true,
  });
  await loginBrowser(page, db, actor.codeAcces, `/dossier/${dossier}`);
  const dialog = page.getByRole("dialog", { name: "Attribuer le dossier" });
  const groups = dialog.getByRole("tab", { name: "Groupes" });
  const people = dialog.getByRole("tab", { name: "Instructeurices" });
  const open = async () => {
    await page.getByRole("button", { name: /Plus d’actions/u }).click();
    await page.getByRole("menuitem", { name: "Attribuer le dossier" }).click();
    await expect(people).toHaveAttribute("aria-selected", "true");
  };
  await open();
  await people.press("ArrowRight");
  await expect(groups).toBeFocused();
  await expect(dialog.getByText("DREAL Bretagne")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Retirer/u })).toHaveCount(0);
  const search = dialog.getByRole("combobox");
  await search.fill("loire");
  await dialog.getByRole("option", { name: /Pays de la Loire/u }).click();
  await dialog.getByRole("button", { name: "Retirer DREAL Bretagne" }).click();
  await expect(dialog.getByRole("button", { name: /Retirer/u })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Annuler" }).click();
  await open();
  await search.fill(actor.email);
  await dialog.getByRole("option", { name: actor.email }).click();
  await groups.click();
  await expect(dialog.getByText("DREAL Bretagne")).toBeVisible();
  await search.fill("44");
  await expect(dialog.getByRole("option", { name: /Pays de la Loire/u })).toBeVisible();
  await search.press("ArrowDown");
  await search.press("Enter");
  await people.click();
  await expect(dialog.getByText(actor.email)).toBeVisible();
  await groups.click();
  await expect(
    dialog.getByRole("button", { name: "Retirer DREAL Pays de la Loire" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Attribuer le dossier" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Vous suivez ce dossier" })).toBeVisible();
  await loginBrowser(page, db, receiver.codeAcces, "/tous-les-dossiers");
  const card = page.getByTestId("card-dossier").filter({ hasText: actor.dossier.name! });
  await expect(card.getByText("Nouveau dossier", { exact: true })).toBeVisible();
  await open();
  await expect(dialog.getByText(actor.email)).toBeVisible();
  await groups.click();
  await expect(dialog.getByText("DREAL Bretagne")).toBeVisible();
  await expect(dialog.getByText("DREAL Pays de la Loire")).toBeVisible();
});
