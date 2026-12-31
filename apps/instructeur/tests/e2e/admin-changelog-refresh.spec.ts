import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

const list = E2E_ADMIN_BASE_URL + "/changelog";
const api = E2E_ADMIN_BASE_URL + "/api/changelog";

for (const [action, method] of Object.entries({
  creation: "POST",
  autosave: "PUT",
  deletion: "DELETE",
})) {
  test(`late changelog ${action} updates the list after returning to it`, async ({
    page,
    db,
    loginAs,
  }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    const creating = method === "POST";
    const deleting = method === "DELETE";
    let endpoint = api;
    if (!creating) {
      const [entry] = await db("changelog")
        .insert({ titre: "Ancienne note", updated_by: admin.email })
        .returning("id");
      endpoint += "/" + entry.id;
    }
    await loginAs(admin.codeAcces);
    await page.goto(list);
    const old = page.getByRole("link", { name: /Ancienne note/u });
    const empty = page.getByText("Aucune entrée pour le moment");
    if (creating) await page.getByRole("button", { name: "Nouvelle entrée" }).click();
    else await old.click();

    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    await page.route(endpoint, async (route) => {
      if (route.request().method() === method) {
        started.resolve();
        await release.promise;
      }
      await route.continue();
    });
    try {
      if (deleting) {
        await page.getByRole("button", { name: "Supprimer le brouillon" }).click();
        await page.getByRole("button", { name: "Supprimer", exact: true }).click();
      } else {
        await page.getByLabel("Titre", { exact: true }).fill("Nouvelle note");
        if (creating) await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
      }
      await started.promise;
      if (deleting) {
        await page.goBack();
      } else {
        const back = page.getByRole("link", { name: creating ? "Annuler" : "Retour", exact: true });
        // The first attempt to leave during autosave waits for the save to finish.
        if (!creating) await back.click();
        const prompt = page.waitForEvent("dialog", { timeout: 5000 });
        page.once("dialog", (dialog) => dialog.accept());
        await back.click();
        expect((await prompt).message()).toContain("en cours");
      }
      await expect(creating ? empty : old).toBeVisible();
      const saved = page.waitForResponse(
        (response) => response.url() === endpoint && response.request().method() === method,
      );
      release.resolve();
      expect((await saved).ok()).toBe(true);
      expect(await db("changelog").pluck("titre")).toEqual(deleting ? [] : ["Nouvelle note"]);
      if (deleting) await expect(empty).toBeVisible();
      else await expect(page.getByRole("link", { name: /Nouvelle note/u })).toBeVisible();
      await expect(old).toHaveCount(0);
      await expect(page).toHaveURL(list);
      await expect(page.locator("header.sticky").getByRole("status")).toBeEmpty();
    } finally {
      release.resolve();
    }
  });
}

test("a slower list response cannot restore a deleted changelog entry", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  const [entry] = await db("changelog")
    .insert({ titre: "Ancienne note", updated_by: admin.email })
    .returning("id");
  await loginAs(admin.codeAcces);
  await page.goto(list);
  await page.getByRole("link", { name: /Ancienne note/u }).click();
  await page.getByRole("button", { name: "Supprimer le brouillon" }).click();

  const remove = Promise.withResolvers<void>();
  const captured = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const endpoint = api + "/" + entry.id;
  await page.route(endpoint, async (route) => {
    await remove.promise;
    await route.continue();
  });
  await page.route(
    api,
    async (route) => {
      const response = await route.fetch();
      captured.resolve();
      await release.promise;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  try {
    const started = page.waitForRequest(endpoint);
    await page.getByRole("button", { name: "Supprimer", exact: true }).click();
    await started;
    await page.goBack();
    await captured.promise;
    remove.resolve();
    const empty = page.getByText("Aucune entrée pour le moment");
    await expect(empty).toBeVisible();
    const stale = page.waitForResponse(api);
    release.resolve();
    expect(await (await stale).json()).toMatchObject([{ id: entry.id }]);
    await page.waitForLoadState("networkidle");
    await expect(empty).toBeVisible();
  } finally {
    remove.resolve();
    release.resolve();
  }
});
