import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { test, expect } from "../fixtures/playwright.ts";

test("the public form loads independently of the session and recovers from a reference failure", async ({
  page,
}) => {
  const session = Promise.withResolvers<void>();
  await page.route("**/api/session", async (route) => {
    await session.promise;
    await route.fulfill({ status: 401 });
  });
  const species = Promise.withResolvers<void>();
  let attempts = 0;
  await page.route("**/api/especes-protegees?documents=0", async (route) => {
    attempts++;
    await species.promise;
    if (attempts === 1) await route.fulfill({ status: 503 });
    else await route.fulfill({ json: [] });
  });
  try {
    await page.goto("/saisie-especes", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Chargement des espèces protégées…")).toBeVisible();
    species.resolve();
    await page.getByRole("button", { name: "Réessayer" }).click();
    await expect(page.getByRole("combobox", { name: "Espèce" })).toBeVisible();
    expect(attempts).toBe(2);
  } finally {
    session.resolve();
    species.resolve();
  }
});

test("refocusing during session startup preserves input and a failed background read can retry on navigation", async ({
  page,
  db,
  loginAs,
}) => {
  const actor = await createInstructeurWithCapToGroup(db);
  await loginAs(actor.codeAcces);
  const session = Promise.withResolvers<void>();
  let sessionRequests = 0;
  let syncRequests = 0;
  await page.route("**/api/session", async (route) => {
    if (++sessionRequests === 1) await session.promise;
    await route.continue();
  });
  await page.route("**/resultats-synchronisation", (route) =>
    ++syncRequests === 1 ? route.fulfill({ status: 503 }) : route.continue(),
  );
  try {
    await page.goto("/saisie-especes", { waitUntil: "domcontentloaded" });
    const field = page.getByRole("combobox", { name: "Espèce", exact: true });
    await field.fill("Fauvette");
    await expect.poll(() => sessionRequests).toBe(1);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    session.resolve();
    await expect(page.getByRole("button", { name: "Mon espace", exact: true })).toBeVisible();
    await expect(field).toHaveValue("Fauvette");
    await page.getByRole("link", { name: "Liste des espèces protégées", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Espèces protégées", exact: true }),
    ).toBeVisible();
    expect(sessionRequests).toBe(1);
    expect(syncRequests).toBe(2);
  } finally {
    session.resolve();
  }
});
