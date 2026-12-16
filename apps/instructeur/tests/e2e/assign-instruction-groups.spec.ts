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
  await loginBrowser(page, db, actor.codeAcces, `/dossier/${dossier}?tab=instruction`);
  const comment = page.getByLabel("Laissez un commentaire");
  await comment.fill("Brouillon à conserver");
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
  await search.press("ArrowDown");
  await search.press("Tab");
  await expect(dialog.getByRole("button", { name: "Annuler" })).toBeFocused();
  await expect(search).toHaveAttribute("aria-expanded", "false");
  await expect(search).not.toHaveAttribute("aria-activedescendant");
  await search.focus();
  await search.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(search).toHaveAttribute("aria-expanded", "false");
  await search.click();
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
  await expect(
    dialog.getByRole("option", { name: "DREAL Pays de la Loire", exact: true }),
  ).toBeVisible();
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
  const session = page.waitForResponse((response) => response.url().endsWith("/api/session"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await (await session).finished();
  await expect(comment).toHaveValue("Brouillon à conserver");
  await open();
  await groups.click();
  await dialog.getByRole("button", { name: "Retirer DREAL Bretagne" }).click();
  page.once("dialog", async (prompt) => {
    expect(prompt.message()).toContain("commentaire non enregistré");
    await prompt.dismiss();
  });
  await dialog.getByRole("button", { name: "Attribuer le dossier" }).click();
  await dialog.getByRole("button", { name: "Annuler" }).click();
  await expect(comment).toHaveValue("Brouillon à conserver");
  await loginBrowser(page, db, receiver.codeAcces, "/tous-les-dossiers");
  const card = page.getByTestId("card-dossier").filter({ hasText: actor.dossier.name! });
  await expect(card.getByText("Nouveau dossier", { exact: true })).toBeVisible();
  await open();
  await expect(dialog.getByText(actor.email)).toBeVisible();
  await groups.click();
  await expect(dialog.getByText("DREAL Bretagne")).toBeVisible();
  await expect(dialog.getByText("DREAL Pays de la Loire")).toBeVisible();
});

test("identically named groups remain distinct across search and selection", async ({
  page,
  db,
}) => {
  const actor = await createInstructeurWithDossier(db);
  const [first, second] = await db("groupe_instructeurs")
    .insert([{ name: "Service régional" }, { name: "Service régional" }])
    .returning("id");
  await db("groupe_departement").insert([
    { groupe_instructeurs: first.id, department: "44" },
    { groupe_instructeurs: second.id, department: "49" },
  ]);
  const dossier = actor.dossier.id;
  await loginBrowser(page, db, actor.codeAcces, `/dossier/${dossier}?tab=instruction`);
  const dialog = page.getByRole("dialog", { name: "Attribuer le dossier" });
  const openGroups = async () => {
    await page.getByRole("button", { name: /Plus d’actions/u }).click();
    await page.getByRole("menuitem", { name: "Attribuer le dossier" }).click();
    await dialog.getByRole("tab", { name: "Groupes" }).click();
  };
  await openGroups();
  const search = dialog.getByRole("combobox");
  await search.fill("49");
  await dialog.getByRole("option", { name: "Service régional (49)", exact: true }).click();
  await dialog.getByRole("button", { name: "Attribuer le dossier" }).click();
  await expect(dialog).toBeHidden();
  expect(await db("dossier_group_override").where({ dossier })).toMatchObject([
    { groupe_instructeurs: second.id, mode: "include" },
  ]);
  await openGroups();
  await search.fill("Service régional");
  await expect(dialog.getByRole("option")).toHaveText("Service régional (44)");
  await expect(dialog.getByRole("button", { name: "Retirer Service régional (49)" })).toBeVisible();
});

test("rechecking group access preserves a draft on a different dossier", async ({ page, db }) => {
  const actor = await createInstructeurWithDossier(db);
  await loginBrowser(page, db, actor.codeAcces, `/dossier/${actor.dossier.id}?tab=instruction`);
  const comment = page.getByLabel("Laissez un commentaire");
  await comment.fill("Brouillon de mon dossier");
  await db("administration_event").insert({
    actor: actor.id,
    action: "dossier_assignment_saved",
    data: JSON.stringify({
      dossier: actor.dossier.id + 1,
      groupe_instructeurs: actor.groupeId.toUpperCase(),
    }),
  });
  const reload = page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame());
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await reload;
  await expect(comment).toHaveValue("Brouillon de mon dossier");
  expect(
    await page.evaluate(() => sessionStorage.getItem("pitchou:comment-before-access-refresh")),
  ).toBeNull();
});
