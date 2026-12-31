import { AUTRE_ACTIVITE_CODE } from "@pitchou/common/activiteCodes.ts";
import { departements } from "@pitchou/common/departements.ts";
import { changeAssignments, changeDossierAccess } from "@pitchou/server/dossierRouting.ts";
import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

test("dashboard links to pending work, respects access and clears resolved alerts", async ({
  page,
  db,
  loginAs,
}, testInfo) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  const dossier = await createDossier(db, { primary_department: null });
  await db("groupe_instructeurs").insert({
    name: "Ancien groupe",
    active: false,
    coverage_needs_review: true,
  });
  const label = "Libellé à vérifier pour le tableau de bord";
  await changeAssignments(
    db,
    (routingTrx) =>
      routingTrx("activite_label").insert({
        label,
        activite_code: AUTRE_ACTIVITE_CODE,
        needs_review: true,
      }),
    { silent: true },
  );
  try {
    await loginAs(admin.codeAcces);
    await page.goto(E2E_ADMIN_BASE_URL);
    const attention = page.getByRole("region", { name: "À votre attention" });
    await expect(attention.getByRole("link")).toHaveCount(4);
    await expect(attention.getByRole("link", { name: /Dossiers sans groupe/u })).toContainText("1");
    await expect(attention.getByRole("link", { name: /Groupes à vérifier/u })).toContainText("1");
    await expect(
      attention.getByRole("link", { name: /Départements sans couverture complète/u }),
    ).toContainText(String(departements.length));
    await expect(page.getByText("Tout est à jour")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("dashboard-attention-desktop.png") });
    await attention.getByRole("link", { name: /Dossiers sans groupe/u }).click();
    await expect(page.locator("#unmatched-dossiers")).toBeInViewport();
    await page.goto(E2E_ADMIN_BASE_URL);
    await attention.getByRole("link", { name: /Groupes à vérifier/u }).click();
    await expect(page.locator("#groups-to-review")).toBeInViewport();
    await page.goto(E2E_ADMIN_BASE_URL);
    await attention.getByRole("link", { name: /Libellés d'activité/u }).click();
    await page.getByRole("button", { name: /libellé.*détecté/u }).click();
    await expect(page.getByText(label, { exact: true }).first()).toBeVisible();

    await changeDossierAccess(db, (routingTrx) =>
      routingTrx("auth_permission_exclusion").insert({
        user_id: admin.id,
        permission: "groups:manage",
      }),
    );
    await page.goto(E2E_ADMIN_BASE_URL);
    await expect(attention.getByRole("link")).toHaveCount(1);
    await expect(attention.getByRole("link", { name: /Libellés d'activité/u })).toBeVisible();
    await changeDossierAccess(db, (routingTrx) =>
      routingTrx("auth_permission_exclusion").where({ user_id: admin.id }).delete(),
    );

    await changeAssignments(
      db,
      (routingTrx) =>
        routingTrx("groupe_departement").insert(
          departements.map(({ code }) => ({
            groupe_instructeurs: admin.groupeId,
            department: code,
          })),
        ),
      { silent: true },
    );
    await changeAssignments(
      db,
      (routingTrx) =>
        routingTrx("groupe_instructeurs")
          .where({ id: admin.groupeId })
          .update({ coverage_needs_review: false }),
      { silent: true },
    );
    await changeAssignments(
      db,
      (routingTrx) => routingTrx("activite_label").where({ label }).update({ needs_review: false }),
      { silent: true },
    );
    await page.goto(E2E_ADMIN_BASE_URL);
    await expect(attention.getByRole("link")).toHaveCount(1);
    await expect(attention.getByRole("link", { name: /Dossiers sans groupe/u })).toBeVisible();
    await changeAssignments(db, (routingTrx) =>
      routingTrx("dossier").where({ id: dossier.id }).update({ primary_department: "75" }),
    );
    await page.goto(E2E_ADMIN_BASE_URL);
    await expect(attention.getByText("Tout est à jour")).toBeVisible();
    await expect(attention.getByRole("link")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("dashboard-all-clear.png") });

    await changeAssignments(
      db,
      (routingTrx) => routingTrx("activite_label").where({ label }).update({ needs_review: true }),
      { silent: true },
    );
    await page.setViewportSize({ width: 390, height: 800 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(E2E_ADMIN_BASE_URL);
    await expect(attention.getByRole("link")).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.screenshot({ path: testInfo.outputPath("dashboard-attention-mobile-dark.png") });
  } finally {
    await changeAssignments(
      db,
      (routingTrx) => routingTrx("activite_label").where({ label }).delete(),
      { silent: true },
    );
  }
});

test("admin can browse all unassigned dossiers one page at a time", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  await db.raw(
    "insert into dossier(name,source) select 'Test '||n, 'onagre' from generate_series(1,21) n",
  );
  await loginAs(admin.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/dossiers#unmatched-dossiers");
  const section = page.locator("#unmatched-dossiers");
  await expect(section.getByRole("heading")).toHaveText("21 dossiers sans groupe");
  await expect(section.locator("tbody tr")).toHaveCount(20);
  await section.getByRole("button", { name: "Page suivante" }).click();
  await expect(section.locator("tbody tr")).toHaveCount(1);
  await expect(section.getByRole("link", { name: "Test 21", exact: true })).toBeVisible();
  await section.getByRole("button", { name: "Page précédente" }).click();
  await expect(section.locator("tbody tr")).toHaveCount(20);
});

for (const change of ["group review", "permission removal"]) {
  test(`dashboard alerts reflect a late ${change} after Back`, async ({ page, db, loginAs }) => {
    const admin = await createInstructeurWithCapToGroup(db, { nomGroupe: "Service Paris" });
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    await loginAs(admin.codeAcces);
    await page.goto(E2E_ADMIN_BASE_URL);
    const attention = page.getByRole("region", { name: "À votre attention" });
    const review = attention.getByRole("link", { name: /Groupes à vérifier/u });
    const coverage = attention.getByRole("link", { name: /Départements sans couverture/u });
    await expect(review).toBeVisible();
    const group = change === "group review";
    if (group) {
      await review.click();
      await page.getByRole("button", { name: "Modifier Service Paris" }).click();
      await page.getByRole("button", { name: "Vérifier les affectations" }).click();
    } else {
      await page.getByRole("link", { name: "Utilisateurs", exact: true }).click();
      await page.getByRole("button", { name: "Modifier " + admin.email }).click();
      await page.getByRole("tab", { name: "Permissions personnalisées" }).click();
      await page.getByRole("combobox", { name: /Gérer les groupes/u }).click();
      await page.getByRole("option", { name: "Refuser" }).click();
    }

    const endpoint = E2E_ADMIN_BASE_URL + (group ? "/groupes-instructeurs" : "/utilisateurs");
    const started = Promise.withResolvers<void>();
    const commit = Promise.withResolvers<void>();
    await page.route(endpoint, async (route) => {
      started.resolve();
      await commit.promise;
      await route.continue();
    });
    try {
      await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
      await started.promise;
      await page.evaluate(() => history.go(-2));
      await expect(review).toBeVisible();
      await expect(coverage).toBeVisible();
      const saved = page.waitForResponse(endpoint);
      commit.resolve();
      expect((await saved).status()).toBe(200);
      await expect(review).toHaveCount(0);
      await expect(attention).toBeVisible();
      await expect(coverage).toHaveCount(group ? 1 : 0);
      await expect(page).toHaveURL(E2E_ADMIN_BASE_URL + "/");
    } finally {
      commit.resolve();
    }
  });
}
