import { test, expect } from "../fixtures/playwright.ts";
import { gotoMesDossiers, setupMesDossiers } from "./mesDossiersFixtures.ts";

test("le retour arrière ferme le panneau des filtres sans annuler ce retour", async ({
  page,
  db,
}) => {
  await setupMesDossiers(db);
  await gotoMesDossiers(page, db);
  const before = page.url();

  await page.getByRole("button", { name: /^Filtres\b/u }).click();
  const modal = page.getByRole("dialog", { name: "Tous les filtres" });
  // Past the drawer's 300 ms debounce, its first run has seen the URL it opened on.
  await page.waitForTimeout(400);
  await modal.locator('label[for="nouvelles-modifications"]').click();
  await expect(page).toHaveURL(/nouveaute=oui/u);
  await expect(modal.getByRole("button", { name: "Voir 2 résultats" })).toBeVisible();

  await page.goBack();
  await expect(modal).toBeHidden();
  await expect(page.getByRole("button", { name: /^Filtres\b/u })).toBeFocused();
  await expect(page).toHaveURL(before);
  // The drawer closes without navigating to its draft, which would undo the user's Back.
  await page.waitForTimeout(500);
  expect(page.url()).toBe(before);

  await page.goForward();
  await expect(page).toHaveURL(/nouveaute=oui/u);
  await expect(page.getByTestId("compteur-dossier")).toContainText("2 dossiers suivis");
});
