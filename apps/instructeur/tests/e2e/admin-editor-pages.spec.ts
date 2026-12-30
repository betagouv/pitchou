import { changeAssignments } from "@pitchou/server/dossierRouting.ts";
import { createGroupeInstructeurs, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

for (const width of [1600, 320]) {
  test(`user and group editors have refreshable pages at ${width}px`, async ({
    page,
    db,
    loginAs,
  }, testInfo) => {
    const actor = await createInstructeurWithCapToGroup(db, { email: "admin@example.org" });
    await db("auth_permission_bundle").insert({ user_id: actor.id, bundle: "administrateur" });
    const [user] = await db("auth_user")
      .insert({ email: "camille@example.org", first_names: "Camille", last_name: "Martin" })
      .returning("*");
    await db("evenement_metrique").insert({
      personne: user.id,
      evenement: "seConnecter",
      date: "2026-02-04T12:00:00.000Z",
    });
    const group = await createGroupeInstructeurs(db, { name: "DREAL Bretagne" });
    await changeAssignments(
      db,
      (routingTrx) =>
        routingTrx("groupe_departement").insert({
          groupe_instructeurs: group.id,
          department: "29",
        }),
      { silent: true },
    );
    const second = await createGroupeInstructeurs(db, { name: "DDTM du Finistère" });
    const archived = await createGroupeInstructeurs(db, {
      name: "Ancien service régional",
    });
    await changeAssignments(
      db,
      (routingTrx) =>
        routingTrx("groupe_instructeurs").where({ id: archived.id }).update({ active: false }),
      { silent: true },
    );
    await db("user_groupe").insert(
      [group, second, archived].map((g) => ({ user_id: user.id, groupe_instructeurs: g.id })),
    );
    await db("groupe_instructeurs").insert(
      Array.from({ length: 12 }, (_, i) => ({ name: `Service ${i + 1}` })),
    );
    await loginAs(actor.codeAcces);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: "dark" });
    const search = "?q=camille&tri=name&ordre=desc&actifs=1&desactives=1";
    const listUrl = `${E2E_ADMIN_BASE_URL}/utilisateurs${search}`;
    await page.goto(listUrl);
    await page.getByRole("button", { name: "Modifier camille@example.org", exact: true }).click();
    await expect(page).toHaveURL(`${E2E_ADMIN_BASE_URL}/utilisateurs/${user.id}${search}`);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Camille Martin");
    await page.getByRole("tab", { name: "Groupes", exact: true }).click();
    await expect(page.locator(".editor-page")).toHaveCSS("max-width", "none");
    const choices = page.getByRole("group", { name: "Choisir les groupes", exact: true });
    await expect(choices).toHaveCSS("max-height", "none");
    expect(await choices.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(
      1,
    );
    const selected = page.getByRole("region", { name: "Groupes sélectionnés", exact: true });
    await expect(selected.getByRole("listitem")).toHaveCount(3);
    await expect(selected).toContainText("Groupe archivé");
    await expect(selected.getByText("Groupe actif", { exact: true })).toHaveCount(0);
    await expect(
      selected.getByRole("button", { name: "Retirer DREAL Bretagne", exact: true }),
    ).toHaveText("");
    await page.screenshot({ path: testInfo.outputPath(`user-groups-page-${width}.png`) });
    await selected.getByRole("button", { name: "Retirer DREAL Bretagne", exact: true }).click();
    await page.getByRole("button", { name: "Annuler", exact: true }).click();
    await expect(page).toHaveURL(listUrl);
    expect(await db("user_groupe").where({ user_id: user.id })).toHaveLength(3);
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Camille Martin");
    await page.getByRole("tab", { name: "Compte et profils", exact: true }).click();
    await expect(page.getByText("04/02/2026", { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`user-account-page-${width}.png`) });
    await page.getByRole("tab", { name: "Permissions personnalisées", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "Permissions personnalisées", exact: true }),
    ).toHaveCSS("border-top-width", "0px");
    await page.screenshot({ path: testInfo.outputPath(`user-permissions-page-${width}.png`) });
    await page.getByRole("link", { name: "Retour", exact: true }).click();
    await expect(page).toHaveURL(listUrl);

    await page.goto(`${E2E_ADMIN_BASE_URL}/groupes-instructeurs/${group.id}`);
    await page.reload();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("DREAL Bretagne");
    await expect(page.getByLabel("Nom du groupe")).toHaveValue("DREAL Bretagne");
    await page.screenshot({ path: testInfo.outputPath(`group-page-${width}.png`) });
    const groupTab = page.getByRole("tab", { name: "Groupe", exact: true });
    await expect(groupTab).toHaveAttribute("aria-selected", "true");
    await groupTab.focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: /Règles/u })).toBeFocused();
    await expect(page.getByLabel("Nom du groupe")).toBeHidden();
    await page.keyboard.press("End");
    await expect(page.getByRole("tab", { name: "Dossiers 0" })).toBeFocused();
    await expect(page.getByText("Aucun dossier n’est affecté à ce groupe.")).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("tab", { name: /Membres/u })).toBeFocused();
    const selectedMembers = page.getByRole("region", { name: "Membres sélectionnés" });
    await expect(selectedMembers.getByRole("listitem")).toHaveCount(1);
    await page.screenshot({ path: testInfo.outputPath(`group-members-page-${width}.png`) });
    await selectedMembers
      .getByRole("button", { name: "Retirer camille@example.org", exact: true })
      .click();
    await expect(page.getByRole("searchbox", { name: "Rechercher un membre" })).toBeFocused();
    await page.getByRole("checkbox", { name: "camille@example.org", exact: true }).click();
    await expect(selectedMembers.getByRole("listitem")).toHaveCount(1);
    expect(await db("user_groupe").where({ groupe_instructeurs: group.id })).toHaveLength(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await groupTab.click();
    await page.getByLabel("Nom du groupe").fill("Brouillon Bretagne");
    await page.getByRole("button", { name: "Vérifier les affectations", exact: true }).click();
    await expect(
      page.getByRole("dialog", { name: "Vérifier les affectations", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("Nom du groupe")).toHaveValue("Brouillon Bretagne");
    await page.getByRole("button", { name: "Vérifier les affectations", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Enregistrer", exact: true })
      .click();
    await expect(page).toHaveURL(`${E2E_ADMIN_BASE_URL}/groupes-instructeurs`);
    expect((await db("groupe_instructeurs").where({ id: group.id }).first()).name).toBe(
      "Brouillon Bretagne",
    );
    await page.goto(`${E2E_ADMIN_BASE_URL}/groupes-instructeurs/nouveau`);
    await expect(page.getByLabel("Nom du groupe")).toHaveValue("");
    await expect(page.getByRole("tab", { name: /Dossiers/u })).toHaveCount(0);
    await page.getByRole("button", { name: "Annuler", exact: true }).click();
    await expect(page).toHaveURL(`${E2E_ADMIN_BASE_URL}/groupes-instructeurs`);
    for (const path of ["utilisateurs/invalid", "groupes-instructeurs/invalid"]) {
      expect((await page.goto(`${E2E_ADMIN_BASE_URL}/${path}`))?.status()).toBe(404);
    }
  });
}

test("editor pages require the same permissions as their directories", async ({
  page,
  db,
  loginAs,
}) => {
  const actor = await createInstructeurWithCapToGroup(db);
  await db("auth_permission").insert({ user_id: actor.id, permission: "admin:access" });
  await loginAs(actor.codeAcces);
  for (const path of [
    "utilisateurs/nouveau",
    `utilisateurs/${actor.id}`,
    "groupes-instructeurs/nouveau",
    "groupes-instructeurs/invalid",
    `api/groupes-instructeurs/${actor.groupeId}/dossiers`,
  ]) {
    expect((await page.goto(`${E2E_ADMIN_BASE_URL}/${path}`))?.status()).toBe(403);
  }
});
