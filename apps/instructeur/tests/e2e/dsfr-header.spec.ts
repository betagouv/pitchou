import { expect, test } from "@playwright/test";

for (const script of ["dsfr.module.js", "dsfr.module.min.js"]) {
  test(`${script} connects each copied mobile control to the right element`, async ({ page }) => {
    await page.route("**/dsfr-header-fixture", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html>
          <html lang="fr">
            <header class="fr-header">
              <div class="fr-header__tools-links">
                <button aria-controls="details">Ouvrir</button>
                <button aria-controls="details aide">Voir les détails et l'aide</button>
                <button aria-controls="details">Fermer</button>
                <div id="details">Détails</div>
              </div>
              <div class="fr-header__menu-links"></div>
            </header>
            <div id="aide">Aide</div>
            <script type="module" src="/docs/style/dsfr/${script}"></script>
          </html>`,
      }),
    );

    await page.goto("/dsfr-header-fixture");
    const mobile = page.locator(".fr-header__menu-links");
    await expect(mobile.locator("#details-mobile")).toHaveText("Détails");
    for (const [label, controls] of [
      ["Ouvrir", "details-mobile"],
      ["Fermer", "details-mobile"],
      ["Voir les détails et l'aide", "details-mobile aide"],
    ]) {
      await expect(mobile.getByRole("button", { name: label })).toHaveAttribute(
        "aria-controls",
        controls,
      );
    }
    await expect(page.locator(".fr-header__tools-links #details")).toHaveText("Détails");
    await expect(page.locator("#aide")).toHaveText("Aide");
  });
}
