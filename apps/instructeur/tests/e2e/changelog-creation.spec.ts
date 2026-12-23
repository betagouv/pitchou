import { test, expect } from "../fixtures/playwright.ts";
import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

test("create-only users compose a draft before saving and cannot edit or publish it afterward", async ({
  page,
  db,
  loginAs,
}) => {
  const user = await createInstructeurWithCapToGroup(db);
  await db("auth_permission").insert([
    { user_id: user.id, permission: "admin:access" },
    { user_id: user.id, permission: "admin:changelog:create" },
  ]);
  await loginAs(user.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/changelog");
  await page.getByRole("button", { name: "Nouvelle entrée", exact: true }).click();
  await expect(page).toHaveURL(/\/changelog\/nouveau$/u);
  await page.getByLabel("Titre", { exact: true }).fill("Première note");
  await page.locator(".tiptap").fill("Le contenu du brouillon initial.");
  await page.getByLabel("Version majeure", { exact: true }).fill("1");
  await page.getByLabel("Version mineure", { exact: true }).fill("2");
  await page.getByLabel("Version correctif", { exact: true }).fill("3");
  expect(await db("changelog")).toHaveLength(0);
  await expect(page.getByRole("switch")).toHaveCount(0);

  const prompt = page.waitForEvent("dialog", { timeout: 5000 });
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Groupes instructeurs", exact: true }).click();
  expect((await prompt).message()).toBe("Quitter cette page sans enregistrer le brouillon ?");
  await expect(page).toHaveURL(/\/changelog\/nouveau$/u);
  await expect(page.getByLabel("Titre", { exact: true })).toHaveValue("Première note");
  await expect(page.locator(".tiptap")).toContainText("Le contenu du brouillon initial.");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("link", { name: "Annuler", exact: true }).click();
  await expect(page).toHaveURL(/\/changelog$/u);
  expect(await db("changelog")).toHaveLength(0);
  await page.getByRole("button", { name: "Nouvelle entrée", exact: true }).click();
  await page.getByLabel("Titre", { exact: true }).fill("Première note");
  await page.locator(".tiptap").fill("Le contenu du brouillon initial.");
  await page.route("**/api/changelog", async (route) => {
    if (route.request().method() === "POST")
      await route.fulfill({ status: 500, body: "Création indisponible" });
    else await route.continue();
  });
  await page.getByRole("button", { name: "Enregistrer le brouillon", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Création indisponible");
  const backPrompt = page.waitForEvent("dialog", { timeout: 5000 });
  await page.evaluate(() => history.back());
  await (await backPrompt).dismiss();
  await expect(page).toHaveURL(/\/changelog\/nouveau$/u);
  await expect(page.getByLabel("Titre", { exact: true })).toHaveValue("Première note");
  await expect(page.locator(".tiptap")).toContainText("Le contenu du brouillon initial.");
  expect(await db("changelog")).toHaveLength(0);
  await page.unroute("**/api/changelog");
  await page.getByRole("button", { name: "Enregistrer le brouillon", exact: true }).click();
  await expect(page).toHaveURL(/\/changelog\/\d+$/u);
  const [entry] = await db("changelog");
  expect(entry).toMatchObject({
    titre: "Première note",
    contenu: "<p>Le contenu du brouillon initial.</p>",
    published: false,
  });
  await expect(page.getByLabel("Titre", { exact: true })).toBeDisabled();
  await expect(page.locator(".tiptap")).toHaveAttribute("contenteditable", "false");
  await expect(page.getByRole("switch")).toBeDisabled();
});

test("leaving during creation keeps the chosen page when the draft response arrives", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  await loginAs(admin.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/changelog/nouveau");
  const cancel = page.getByRole("link", { name: "Annuler", exact: true });
  await cancel.click();
  await expect(page).toHaveURL(/\/changelog$/u);
  await page.getByRole("button", { name: "Nouvelle entrée" }).click();
  await page.getByLabel("Titre", { exact: true }).fill("Nouvelle version");

  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route("**/api/changelog", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    started.resolve();
    await release.promise;
    await route.fulfill({ response });
  });
  try {
    await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
    await started.promise;
    const prompt = page.waitForEvent("dialog", { timeout: 5000 });
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("link", { name: "Groupes instructeurs", exact: true }).click();
    expect((await prompt).message()).toContain("en cours");
    await expect(page).toHaveURL(/\/groupes-instructeurs$/u);
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && response.url().endsWith("/api/changelog"),
    );
    release.resolve();
    await (await saved).finished();
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveURL(/\/groupes-instructeurs$/u);
    await expect(page.locator("header").getByRole("status")).toBeEmpty();
    expect(await db("changelog")).toHaveLength(1);
  } finally {
    release.resolve();
  }
});
