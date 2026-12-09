import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL, E2E_BASE_URL } from "../setup/e2e-global.ts";

for (const { app, url } of [
  { app: "instructeur", url: `${E2E_BASE_URL}/mes-dossiers` },
  { app: "admin", url: `${E2E_ADMIN_BASE_URL}/utilisateurs` },
]) {
  test(`${app} hides a saved page and reloads when it is restored`, async ({
    page,
    db,
    loginAs,
  }) => {
    const user = await createInstructeurWithCapToGroup(db);
    await db("auth_permission_bundle").insert({ user_id: user.id, bundle: "administrateur" });
    await loginAs(user.codeAcces);

    await page.goto(url);
    const heading = page.getByRole("heading", {
      level: 1,
      name: app === "admin" ? "Utilisateurs" : "Mes dossiers",
    });
    await expect(heading).toBeVisible();

    // Dispatch the browser events directly so the test is independent of cache eligibility.
    await expect
      .poll(() =>
        page.evaluate(() => {
          window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
          return document.body.style.display;
        }),
      )
      .toBe("none");
    const reloaded = page.waitForRequest(
      (request) => request.isNavigationRequest() && request.url() === url,
    );
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await reloaded;
    await expect(heading).toBeVisible();
  });
}
