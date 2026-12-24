import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures/playwright.ts";
import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

const email = "admin@example.org";

test.beforeEach(async ({ db, loginAs }) => {
  const admin = await createInstructeurWithCapToGroup(db, { email });
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  await loginAs(admin.codeAcces);
});

async function cancelUnload(page: Page, action: "close" | "reload") {
  const confirmation = page.waitForEvent("dialog", { timeout: 5000 });
  const leaving =
    action === "close"
      ? page.close({ runBeforeUnload: true })
      : page.evaluate(() => location.reload());
  const dialog = await confirmation;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await leaving;
}

test("closing a new changelog entry asks before losing the draft", async ({ page, db }) => {
  await page.goto(E2E_ADMIN_BASE_URL + "/changelog/nouveau");
  const title = page.getByLabel("Titre", { exact: true });
  await title.click();
  await title.fill("Nouvelle note");
  await cancelUnload(page, "close");
  await expect(title).toHaveValue("Nouvelle note");
  expect(await db("changelog")).toHaveLength(0);
});

test("reloading a changelog entry warns after a failed save and stops warning after recovery", async ({
  page,
  db,
}) => {
  const [{ id }] = await db("changelog")
    .insert({ titre: "Titre initial", updated_by: email })
    .returning("id");
  await page.goto(`${E2E_ADMIN_BASE_URL}/changelog/${id}`);
  const title = page.getByLabel("Titre", { exact: true });
  await title.click();
  await page.route(`**/api/changelog/${id}`, (route) => route.fulfill({ status: 503 }), {
    times: 1,
  });
  await title.fill("À conserver");
  await expect(page.getByRole("alert")).toBeVisible();
  await cancelUnload(page, "reload");
  await expect(title).toHaveValue("À conserver");
  await title.fill("Titre corrigé");
  await expect(page.locator("header").getByRole("status")).toHaveText("Enregistré");
  const prompts: string[] = [];
  page.on("dialog", async (prompt) => {
    prompts.push(prompt.type());
    await prompt.accept();
  });
  await page.reload();
  await expect(title).toHaveValue("Titre corrigé");
  expect(prompts).toEqual([]);
});

async function holdNextSave(page: Page, id: number) {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route(
    `**/api/changelog/${id}`,
    async (route) => {
      started.resolve();
      await release.promise;
      await route.continue();
    },
    { times: 1 },
  );
  return { started: started.promise, release: release.resolve };
}

test("a media timeout releases the editor and lets the admin retry", async ({ page, db }) => {
  const [{ id }] = await db("changelog")
    .insert({ titre: "Illustration", updated_by: email })
    .returning("id");
  await page.goto(`${E2E_ADMIN_BASE_URL}/changelog/${id}`);
  const media = `**/api/changelog/${id}/media`;
  await page.route(media, (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 504 }) : route.continue(),
  );
  const input = page.locator('input[type="file"]');
  const file = "../admin/static/favicon/apple-touch-icon.png";
  await input.setInputFiles(file);
  await expect(page.getByText(/Le traitement du média a pris trop de temps/u)).toBeVisible();
  await expect(page.getByRole("button", { name: "Insérer un média" })).toBeEnabled();
  await expect(page.locator(".tiptap img")).toHaveCount(0);
  await page.unroute(media);
  await input.setInputFiles(file);
  await expect(page.locator(".tiptap img")).toBeVisible();
  await expect(page.locator("header").getByRole("status")).toHaveText("Enregistré");
});

test("opening another tab keeps a new image while its first autosave is pending", async ({
  page,
  context,
  db,
}) => {
  const [{ id }] = await db("changelog")
    .insert({ titre: "Illustration", updated_by: email })
    .returning("id");
  await page.goto(`${E2E_ADMIN_BASE_URL}/changelog/${id}`);
  const save = await holdNextSave(page, id);
  const image = page.locator(".tiptap img");
  try {
    await page
      .locator('input[type="file"]')
      .setInputFiles("../admin/static/favicon/apple-touch-icon.png");
    await expect(image).toBeVisible();
    await save.started;
    const otherTab = await context.newPage();
    const cleanup = otherTab.waitForResponse(
      (response) =>
        response.request().method() === "DELETE" &&
        response.url().endsWith(`/changelog/${id}/media`),
    );
    await otherTab.goto(page.url());
    expect((await cleanup).status()).toBe(204);
    await otherTab.close();
  } finally {
    save.release();
  }
  await expect(page.locator("header").getByRole("status")).toHaveText("Enregistré");
  const url = await image.evaluate((img: HTMLImageElement) => img.src);
  expect((await page.request.get(url)).status()).toBe(200);
});

test("cancelling a reload during autosave keeps a removed image available for undo", async ({
  page,
  db,
}) => {
  const [{ id }] = await db("changelog")
    .insert({ titre: "Illustration", updated_by: email })
    .returning("id");
  await page.goto(`${E2E_ADMIN_BASE_URL}/changelog/${id}`);
  const status = page.locator("header").getByRole("status");
  await page
    .locator('input[type="file"]')
    .setInputFiles("../admin/static/favicon/apple-touch-icon.png");
  const image = page.locator(".tiptap img");
  await expect(image).toBeVisible();
  await expect(status).toHaveText("Enregistré");
  const url = await image.evaluate((img: HTMLImageElement) => img.src);

  const save = await holdNextSave(page, id);
  try {
    await page.locator(".tiptap").press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await expect(image).toHaveCount(0);
    await save.started;
    await cancelUnload(page, "reload");
  } finally {
    save.release();
  }
  await expect(status).toHaveText("Enregistré");
  await page.locator(".tiptap").press("ControlOrMeta+z");
  await expect(image).toHaveAttribute("src", new URL(url).pathname);
  await expect(status).toHaveText("Enregistré");
  expect((await page.request.get(url)).ok()).toBe(true);
});
