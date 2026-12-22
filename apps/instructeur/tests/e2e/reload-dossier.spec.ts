import { loginBrowser } from "../helpers/browserAuth.ts";
import { test, expect } from "../fixtures/playwright.ts";
import { createInstructeurWithDossier } from "../factories/index.ts";

test("l'accès direct à /dossier/[id] (équivalent reload) ne déclenche pas une 500", async ({
  page,
  db,
  loginAs,
}) => {
  const { codeAcces, dossier } = await createInstructeurWithDossier(db, {
    email: "jane@doe.fr",
    dossierNom: "Dossier test reload",
  });
  await loginAs(codeAcces);
  const related: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      request.method() === "GET" &&
      ["/dossiers/notifications", "/dossiers/relation-suivis"].includes(url.pathname)
    )
      related.push(url.pathname + url.search);
  });

  await page.goto(`/dossier/${dossier.id}`);

  await expect(page.getByRole("heading", { name: dossier.name! })).toBeVisible();
  const follows = "/dossiers/relation-suivis?dossierId=" + dossier.id;
  expect(related).toEqual([follows]);

  await page.goto(`/dossier/${dossier.id}?lecture=1`);
  await page.getByRole("button", { name: "Repasser en mode édition" }).click();
  await expect(page.getByText("Dossier en lecture seule", { exact: true })).toHaveCount(0);
  expect(related).toEqual([follows, follows, follows]);
});

test("a delayed preview does not undo a follow saved while it was loading", async ({
  page,
  db,
  loginAs,
}) => {
  const user = await createInstructeurWithDossier(db);
  await loginAs(user.codeAcces);
  await page.goto(`/dossier/${user.dossier.id}`);
  const follow = page.getByRole("button", { name: "Suivre ce dossier", exact: true });
  await expect(follow).toBeVisible();

  const captured = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route(
    "**/dossiers/relation-suivis?*",
    async (route) => {
      const response = await route.fetch();
      captured.resolve();
      await release.promise;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  try {
    await page.getByRole("button", { name: /Plus d’actions/u }).click();
    await page.getByRole("menuitem", { name: "Voir le dossier en lecture seule" }).click();
    await captured.promise;
    const saved = page.waitForResponse("**/dossiers/relation-suivis");
    await follow.click();
    expect((await saved).status()).toBe(204);
  } finally {
    release.resolve();
  }
  await expect(page.getByText("Dossier en lecture seule", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Vous suivez ce dossier" })).toBeVisible();
  await page.getByRole("button", { name: /^Suivi par /u }).click();
  await expect(
    page.getByRole("dialog", { name: "Suivi du dossier" }).getByText(user.email),
  ).toBeVisible();
});

test("recharger /dossier/[id] ne déclenche pas une 500", async ({ page, db }) => {
  const { codeAcces, dossier } = await createInstructeurWithDossier(db, {
    email: "jane@doe.fr",
    dossierNom: "Dossier test reload bis",
  });

  // Log in via the URL (the working path), then reload to reproduce the bug.
  await loginBrowser(page, db, codeAcces);
  await expect(page.getByRole("heading", { level: 1, name: "Mes dossiers" })).toBeVisible();

  await page.goto(`/dossier/${dossier.id}`);
  await expect(page.getByRole("heading", { name: dossier.name! })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: dossier.name! })).toBeVisible();
});
