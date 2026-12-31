import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

test("a failed deletion keeps the entry editable and lets the admin retry", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  const [entry] = await db("changelog")
    .insert({ titre: "Note à reprendre", updated_by: admin.email })
    .returning("id");
  await loginAs(admin.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/changelog/" + entry.id);
  const remove = page.getByRole("button", { name: "Supprimer le brouillon" });
  const confirm = page.getByRole("button", { name: "Supprimer", exact: true });
  await remove.click();
  await page.route(
    "**/api/changelog/" + entry.id,
    (route) => route.fulfill({ status: 503, body: "Indisponible" }),
    { times: 1 },
  );
  await confirm.click();
  await expect(page.getByRole("dialog")).toContainText("Indisponible");
  await page.getByRole("dialog").getByRole("button", { name: "Annuler" }).click();
  await page.getByLabel("Titre", { exact: true }).fill("Note corrigée");
  await expect(page.locator("header.sticky").getByRole("status")).toHaveText("Enregistré");
  expect(await db("changelog").where({ id: entry.id }).pluck("titre")).toEqual(["Note corrigée"]);
  await remove.click();
  await confirm.click();
  await expect(page).toHaveURL(E2E_ADMIN_BASE_URL + "/changelog");
  expect(await db("changelog").where({ id: entry.id })).toHaveLength(0);
});

const cases = {
  draft: "a delayed changelog deletion preserves the new dossier draft",
  leaving: "a delayed changelog deletion respects a pending return to the directory",
  autosave: "deleting an entry preserves Back deferred by an unfinished autosave",
  missing: "Back survives a missing entry response before deletion finishes",
  forward: "Forward during a deferred return does not leave a blocked deletion dialog",
  stay: "deleting an entry returns to the changelog with confirmation",
};

for (const [scenario, title] of Object.entries(cases)) {
  test(title, async ({ page, db, loginAs }) => {
    const admin = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
    const [entry] = await db("changelog")
      .insert({ titre: "Ancienne note", updated_by: admin.email })
      .returning("id");
    await loginAs(admin.codeAcces);
    const list = E2E_ADMIN_BASE_URL + "/changelog";
    const previous =
      E2E_ADMIN_BASE_URL + (scenario === "draft" ? "/dossiers/nouveau" : "/utilisateurs");
    if (scenario === "missing") await page.clock.install();
    await page.goto(previous);
    await page.getByRole("link", { name: "Changelog", exact: true }).click();
    await page.getByRole("link", { name: /Ancienne note/u }).click();
    const endpoint = E2E_ADMIN_BASE_URL + "/api/changelog/" + entry.id;
    const deleted = Promise.withResolvers<number>();
    const release = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const saved = Promise.withResolvers<number>();
    const releaseSave = Promise.withResolvers<void>();
    const autosaving = ["autosave", "missing", "forward"].includes(scenario);
    await page.route(endpoint, async (route) => {
      if (autosaving && route.request().method() === "PUT") {
        if (scenario === "missing") {
          await releaseSave.promise;
          return route.continue();
        }
        const response = await route.fetch();
        saved.resolve(response.status());
        await releaseSave.promise;
        return route.fulfill({ response });
      }
      if (route.request().method() !== "DELETE") return route.continue();
      const response = await route.fetch();
      deleted.resolve(response.status());
      await release.promise;
      await route.fulfill({ response });
    });
    const feedback = page.locator("header.sticky").getByRole("status");
    const project = page.locator("#project-name");
    try {
      if (autosaving) {
        const put = page.waitForRequest(
          (request) => request.url() === endpoint && request.method() === "PUT",
        );
        await page.getByLabel("Titre", { exact: true }).fill("Note modifiée");
        await put;
        if (scenario !== "missing") expect(await saved.promise).toBe(200);
      }
      await page.getByRole("button", { name: "Supprimer le brouillon" }).click();
      await page.getByRole("button", { name: "Supprimer", exact: true }).click();
      expect(await deleted.promise).toBe(204);
      const loading = Promise.withResolvers<void>();
      if (scenario === "leaving" || scenario === "forward") {
        await page.route("**/utilisateurs/__data.json*", async (route) => {
          loading.resolve();
          await resume.promise;
          await route.continue();
        });
      }
      if (scenario === "leaving") {
        await page.evaluate(() => history.go(-2));
        await loading.promise;
      } else if (autosaving) {
        // The editor cancels Back and restores the current history item until autosave finishes.
        await page.evaluate(
          () =>
            new Promise<void>((resolve) => {
              const source = location.href;
              window.addEventListener("popstate", function restored() {
                if (location.href !== source) return;
                window.removeEventListener("popstate", restored);
                resolve();
              });
              history.go(-2);
            }),
        );
        if (scenario === "missing") {
          const put = page.waitForResponse(endpoint);
          releaseSave.resolve();
          expect((await put).status()).toBe(404);
          await expect(page.getByRole("alert")).toContainText("Cette entrée n’existe plus.");
          // Allow the autosave flush to observe the failed PUT before the DELETE settles.
          await page.clock.runFor(100);
        }
      } else if (scenario === "draft") {
        await page.evaluate(() => history.go(-2));
        await project.fill("Projet à conserver");
      }
      const response = page.waitForResponse(endpoint);
      release.resolve();
      await (await response).finished();
      if (scenario === "stay") {
        await expect(page).toHaveURL(list);
        await expect(feedback).toHaveText("Entrée supprimée");
      } else if (scenario === "forward") {
        await loading.promise;
        await page.evaluate(() => history.go(2));
        await expect(page).toHaveURL(list + "/" + entry.id);
        resume.resolve();
        await expect(page.getByRole("link", { name: "Retour à la liste" })).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(0);
      } else {
        if (scenario === "draft") {
          await expect(page.locator("#urgent-contact-phone")).toBeVisible();
          await page.locator("#urgent-contact-phone").fill("0100000000");
          await expect(project).toHaveValue("Projet à conserver");
        } else {
          if (scenario === "leaving") {
            await expect(page.getByRole("link", { name: "Retour à la liste" })).toBeVisible();
            resume.resolve();
          }
          // Back updates the URL before the directory has actually rendered.
          await expect(
            page.getByRole("searchbox", { name: "Rechercher un utilisateur" }),
          ).toBeVisible();
        }
        await expect(page).toHaveURL(previous);
        expect((await feedback.innerText()).trim()).toBe("");
      }
      expect(await db("changelog").where({ id: entry.id })).toHaveLength(0);
    } finally {
      releaseSave.resolve();
      release.resolve();
      resume.resolve();
    }
  });
}
