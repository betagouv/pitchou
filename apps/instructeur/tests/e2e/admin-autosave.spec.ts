import { test, expect } from "../fixtures/playwright.ts";
import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

for (const reply of ["delayed", "lost"]) {
  test(`undoing an edit while the autosave response is ${reply} restores the saved title`, async ({
    page,
    db,
    loginAs,
  }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    const original = "Titre initial";
    const [{ id }] = await db("changelog")
      .insert({ titre: original, updated_by: admin.email })
      .returning("id");
    await loginAs(admin.codeAcces);
    await page.goto(`${E2E_ADMIN_BASE_URL}/changelog/${id}`);
    const title = page.getByLabel("Titre", { exact: true });
    await expect(title).toHaveValue(original);

    const committed = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    await page.route(
      `**/api/changelog/${id}`,
      async (route) => {
        const response = await route.fetch();
        committed.resolve();
        await release.promise;
        if (reply === "lost") await route.abort("failed");
        else await route.fulfill({ response });
      },
      { times: 1 },
    );
    const savedTitle = async () => (await db("changelog").where({ id }).first("titre")).titre;
    try {
      await title.fill("Titre provisoire");
      await committed.promise;
      expect(await savedTitle()).toBe("Titre provisoire");
      await title.fill(original);
    } finally {
      release.resolve();
    }
    await expect(page.locator("header").getByRole("status")).toHaveText("Enregistré");
    expect(await savedTitle()).toBe(original);
    await page.reload();
    await expect(title).toHaveValue(original);
  });
}

test("after a failed autosave admins can retry the same edit or confirm leaving", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  const [{ id }] = await db("changelog")
    .insert({ titre: "Titre initial", updated_by: admin.email })
    .returning("id");
  await loginAs(admin.codeAcces);
  await page.goto(`${E2E_ADMIN_BASE_URL}/changelog/${id}`);
  const title = page.getByLabel("Titre", { exact: true });
  const back = page.getByRole("link", { name: "Retour", exact: true });
  const retry = page.getByRole("button", { name: "Réessayer l’enregistrement" });
  const endpoint = `**/api/changelog/${id}`;
  await page.route(endpoint, (route) => route.fulfill({ status: 503 }), { times: 2 });
  await title.fill("À conserver");
  await expect(page.getByRole("alert")).toContainText("503");
  const prompt = page.waitForEvent("dialog", { timeout: 5000 });
  page.once("dialog", (dialog) => dialog.dismiss());
  await back.click();
  expect((await prompt).message()).toBe(
    "L’enregistrement a échoué. Quitter cette page sans enregistrer vos modifications ?",
  );
  await expect(title).toHaveValue("À conserver");
  await retry.click();
  await expect(page.getByRole("alert")).toContainText("503");
  await retry.click();
  await expect(page.locator("header").getByRole("status")).toHaveText("Enregistré");
  await expect(retry).toHaveCount(0);
  await back.click();
  await expect(page).toHaveURL(/\/changelog$/u);
  await page.getByRole("link", { name: /À conserver/u }).click();
  await expect(title).toHaveValue("À conserver");

  await page.route(endpoint, (route) => route.fulfill({ status: 503 }));
  await title.fill("À abandonner");
  await expect(retry).toBeVisible();
  const confirmation = page.waitForEvent("dialog", { timeout: 5000 });
  await page.evaluate(() => history.back());
  const dialog = await confirmation;
  expect(dialog.type()).toBe("confirm");
  await dialog.accept();
  await expect(page).toHaveURL(/\/changelog$/u);
  expect(await db("changelog").where({ id }).first("titre")).toEqual({ titre: "À conserver" });
});

test("admin autosave uses the header and keeps failed saves beside the editor", async ({
  page,
  db,
  loginAs,
}) => {
  const administrator = await createInstructeurWithCapToGroup(db, { email: "admin@example.org" });
  await db("auth_permission_bundle").insert({
    user_id: administrator.id,
    bundle: "administrateur",
  });
  await loginAs(administrator.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/changelog");
  await page.locator("header").getByRole("button", { name: "Nouvelle entrée" }).click();
  await expect(page.getByLabel("Titre", { exact: true })).toBeVisible();
  const status = page.locator("header").getByRole("status");
  await page.getByRole("button", { name: "Enregistrer le brouillon", exact: true }).click();
  await expect(page).toHaveURL(/\/changelog\/\d+$/u);
  await expect(status).toHaveText("Brouillon créé");
  await page.getByLabel("Titre", { exact: true }).fill("Nouvelle version");
  await expect(status).toHaveText("Enregistrement…");
  await expect(status).toHaveText("Enregistré");
  await expect(page.locator("main").getByRole("status")).toHaveCount(0);

  await page.route("**/api/changelog/*", async (route) => {
    if (route.request().method() === "PUT")
      await route.fulfill({ status: 500, body: "Sauvegarde indisponible" });
    else await route.continue();
  });
  await page.getByLabel("Titre", { exact: true }).fill("Modification non enregistrée");
  await expect(page.getByRole("alert")).toContainText("Sauvegarde indisponible");
  await expect(status).toBeEmpty();

  await page.unroute("**/api/changelog/*");
  await page.getByLabel("Titre", { exact: true }).fill("Version corrigée");
  await expect(status).toHaveText("Enregistré");

  // A successful save resumes navigation without showing feedback on the next page.
  let releaseSave!: () => void;
  let markStarted!: () => void;
  const saveHeld = new Promise<void>((resolve) => {
    releaseSave = resolve;
  });
  const saveStarted = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  await page.route("**/api/changelog/*", async (route) => {
    if (route.request().method() === "PUT") {
      markStarted();
      await saveHeld;
    }
    await route.continue();
  });
  await page.getByLabel("Titre", { exact: true }).fill("Enregistrement avant navigation");
  await saveStarted;
  await expect(status).toHaveText("Enregistrement…");
  const saveFinished = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" && response.url().includes("/api/changelog/"),
  );
  try {
    await page.getByRole("link", { name: "Groupes instructeurs", exact: true }).click();
    await expect(status).toHaveText("Enregistrement…");
  } finally {
    releaseSave();
  }
  expect((await saveFinished).ok()).toBe(true);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Groupes instructeurs");
  await expect(status).toBeEmpty();
});
