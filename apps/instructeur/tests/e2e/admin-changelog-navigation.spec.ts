import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures/playwright.ts";
import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

test.beforeEach(async ({ page, db, loginAs }) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  await db("changelog").insert({ titre: "Titre initial", updated_by: admin.email });
  await loginAs(admin.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/changelog");
  await page.getByRole("link", { name: /Titre initial/u }).click();
  await expect(page.getByLabel("Titre", { exact: true })).toHaveValue("Titre initial");
});

async function holdSave(page: Page, result: "fail" | "save") {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route(
    "**/api/changelog/*",
    async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      started.resolve();
      await release.promise;
      if (result === "fail") await route.fulfill({ status: 503, body: "Indisponible" });
      else await route.continue();
    },
    { times: 1 },
  );
  return { started: started.promise, release: release.resolve };
}

test("a failed save during mobile navigation keeps the draft and retry button accessible", async ({
  page,
  db,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const title = page.getByLabel("Titre", { exact: true });
  const save = await holdSave(page, "fail");
  try {
    await title.fill("Brouillon mobile");
    await save.started;
    await page.getByRole("button", { name: "Ouvrir le menu" }).click();
    await page.getByRole("link", { name: "Groupes instructeurs", exact: true }).click();
    await expect(page.locator("#admin-mobile-sidebar")).toBeHidden();
    await expect(title).toHaveValue("Brouillon mobile");
    await expect(page.locator("header").getByRole("status")).toHaveText("Enregistrement…");
  } finally {
    save.release();
  }
  await expect(page.getByRole("alert")).toContainText("Indisponible");
  await page.getByRole("button", { name: "Réessayer l’enregistrement" }).click();
  await expect(page.locator("header").getByRole("status")).toHaveText("Enregistré");
  await expect(title).toHaveValue("Brouillon mobile");
  expect(await db("changelog").first("titre")).toEqual({ titre: "Brouillon mobile" });
});

test("a draft deleted in another tab cannot be marked as saved", async ({ page, context, db }) => {
  const editorUrl = page.url();
  const otherTab = await context.newPage();
  await otherTab.goto(editorUrl);
  await otherTab.getByRole("button", { name: "Supprimer le brouillon" }).click();
  await otherTab.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(otherTab).toHaveURL(E2E_ADMIN_BASE_URL + "/changelog");
  await otherTab.close();

  const title = page.getByLabel("Titre", { exact: true });
  const save = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" && response.url().includes("/api/changelog/"),
  );
  await title.fill("À conserver");
  expect((await save).status()).toBe(404);
  await expect(page.getByRole("alert")).toContainText("Cette entrée n’existe plus.");
  await expect(page.locator("header").getByRole("status")).toBeEmpty();
  await expect(page.getByRole("button", { name: "Réessayer l’enregistrement" })).toHaveCount(0);

  const prompt = page.waitForEvent("dialog", { timeout: 5000 });
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Retour", exact: true }).click();
  expect((await prompt).message()).toContain("sans enregistrer");
  await expect(page).toHaveURL(editorUrl);
  await expect(title).toHaveValue("À conserver");
  expect(await db("changelog")).toHaveLength(0);
});

test("a delayed autosave cannot overwrite a confirmed recovery", async ({ page, db }) => {
  const title = page.getByLabel("Titre", { exact: true });
  const endpoint = page.url().replace("/changelog/", "/api/changelog/");
  // Simulate losing the connection before the first request reaches the server.
  await page.route(endpoint, (route) => route.abort("failed"), { times: 1 });
  const firstSave = page.waitForRequest(endpoint);
  await title.fill("Titre provisoire");
  const request = await firstSave;
  await expect(page.getByRole("alert")).toContainText("Échec de l'enregistrement");

  await title.fill("Titre à conserver");
  await expect(page.locator("header").getByRole("status")).toHaveText("Enregistré");
  // Deliver the original request after the newer edit has committed.
  const delayed = await page.request.put(endpoint, {
    headers: request.headers(),
    data: request.postData()!,
  });
  expect(await db("changelog").first("titre")).toEqual({ titre: "Titre à conserver" });
  expect(delayed.status()).toBe(409);
  await page.reload();
  await expect(title).toHaveValue("Titre à conserver");
});

test("admins can retry an edit once the shared migration finishes", async ({ page, db }) => {
  const title = page.getByLabel("Titre", { exact: true });
  await db.schema.renameTable("changelog_autosave", "pending_changelog_autosave");
  try {
    await title.fill("Pendant la mise à jour");
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("503");
    await expect(alert).toContainText("Réessayez après la mise à jour de Pitchou.");
    await expect(title).toHaveValue("Pendant la mise à jour");
    expect(await db("changelog").first("titre")).toEqual({ titre: "Titre initial" });
  } finally {
    await db.schema.renameTable("pending_changelog_autosave", "changelog_autosave");
  }
  await page.getByRole("button", { name: "Réessayer l’enregistrement" }).click();
  await expect(page.locator("header").getByRole("status")).toHaveText("Enregistré");
  expect(await db("changelog").first("titre")).toEqual({ titre: "Pendant la mise à jour" });
});

test("Back saves the latest edit before returning to the list and preserves Forward", async ({
  page,
}) => {
  const title = page.getByLabel("Titre", { exact: true });
  const save = await holdSave(page, "save");
  try {
    await title.fill("Titre provisoire");
    await save.started;
    await title.fill("Dernière modification");
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const source = location.href;
          window.addEventListener("popstate", function restored() {
            if (location.href !== source) return;
            window.removeEventListener("popstate", restored);
            resolve();
          });
          history.back();
        }),
    );
    await expect(title).toHaveValue("Dernière modification");
  } finally {
    save.release();
  }
  await expect(page.getByRole("link", { name: /Dernière modification/u })).toBeVisible();
  await page.goForward();
  await expect(title).toHaveValue("Dernière modification");
});

test("declining a second exit cancels the pending navigation", async ({ page }) => {
  const title = page.getByLabel("Titre", { exact: true });
  const back = page.getByRole("link", { name: "Retour", exact: true });
  const save = await holdSave(page, "save");
  try {
    await title.fill("Rester ici");
    await back.click();
    await save.started;
    const prompt = page.waitForEvent("dialog", { timeout: 5000 });
    page.once("dialog", (dialog) => dialog.dismiss());
    await back.click();
    expect((await prompt).message()).toContain("en cours");
  } finally {
    save.release();
  }
  await expect(page.locator("header").getByRole("status")).toHaveText("Enregistré");
  await page.waitForLoadState("networkidle");
  await expect(title).toHaveValue("Rester ici");
});

test("a missing date requires confirmation instead of silently abandoning the draft", async ({
  page,
}) => {
  const date = page.locator("#changelog-date");
  await date.clear();
  await expect(page.getByRole("alert")).toContainText("Renseignez la date");
  await expect(page.locator("header").getByRole("status")).toBeEmpty();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Brouillon");
  const prompt = page.waitForEvent("dialog", { timeout: 5000 });
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Retour", exact: true }).click();
  expect((await prompt).message()).toContain("date");
  await expect(date).toHaveValue("");
});
