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
