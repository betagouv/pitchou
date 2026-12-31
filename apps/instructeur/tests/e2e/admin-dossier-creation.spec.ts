import type { Page } from "@playwright/test";
import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { chooseInSelect } from "../helpers/select.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

const list = E2E_ADMIN_BASE_URL + "/dossiers";

async function fillQuickForm(page: Page) {
  await page.getByRole("button", { name: "Créer un dossier", exact: true }).click();
  await page.locator("#new-dossier-name").fill("Projet Seine");
  await chooseInSelect(page.locator("#new-dossier-groupe"), "75 - Paris");
  await page.locator('label[for="new-porteur-physique"]').click();
  await page.locator("#new-porteur-last-name").fill("Martin");
  await page.locator("#new-porteur-first-names").fill("Camille");
}

async function fillFullForm(page: Page) {
  await page.goto(list + "/nouveau");
  await page.locator("#urgent-contact-phone").fill("0100000000");
  await page.locator("#project-name").fill("Projet Seine");
  await chooseInSelect(
    page.locator("#main-activite"),
    "Aménagements fonciers (AFAF, remembrement)",
  );
  await page.locator('label[for="request-context-1"]').click();
  await page.locator("#accompaniment-need").fill("Conseils");
  await page.locator('label[for="demandeur-physical"]').click();
  await page.locator("#physical-last-name").fill("Martin");
  await page.locator("#physical-first-names").fill("Camille");
  await chooseInSelect(page.locator("#location-primary-department"), "75 – Paris");
  await page.locator('label[for="location-scope-france"]').click();
  await page.locator("#project-description").fill("Description du projet");
  await page.locator('label[for="ae-regime-non"]').click();
}

test("leaving during the redirect cannot re-enable a submitted dossier", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  await loginAs(admin.codeAcces);
  await fillFullForm(page);
  const detail = "**/dossiers/*/__data.json*";
  const openDetail = Promise.withResolvers<void>();
  const openList = Promise.withResolvers<void>();
  await page.route(detail, async (route) => {
    await openDetail.promise;
    await route.continue();
  });
  await page.route("**/dossiers/__data.json*", async (route) => {
    await openList.promise;
    await route.continue();
  });
  try {
    const redirect = page.waitForRequest(detail);
    await page.getByRole("button", { name: "Créer le dossier", exact: true }).click();
    await redirect;
    const leaving = page.waitForRequest("**/dossiers/__data.json*");
    await page.getByRole("link", { name: "Retour aux dossiers", exact: true }).click();
    await leaving;
    const response = page.waitForResponse(detail);
    openDetail.resolve();
    await (await response).finished();
    await expect(page.getByRole("button", { name: "Dossier créé", exact: true })).toBeDisabled();
    openList.resolve();
    await expect(page).toHaveURL(list);
    await expect(page.locator("header.sticky").getByRole("status")).toBeEmpty();
  } finally {
    openDetail.resolve();
    openList.resolve();
  }
});

for (const form of ["quick", "full"]) {
  const outcomes = {
    leave: "keeps the next draft",
    stay: "opens the new dossier",
    pending:
      form === "quick" ? "finishes after list pagination" : "waits for the return to the list",
  };
  for (const [scenario, outcome] of Object.entries(outcomes)) {
    test(`delayed ${form} dossier creation ${outcome}`, async ({ page, db, loginAs }) => {
      const admin = await createInstructeurWithCapToGroup(db);
      await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
      const existing = await createDossier(db, {
        source: "pitchou",
        demarche_number: null,
        name: "Projet Loire",
      });
      const existingUrl = list + "/" + existing.id;
      await loginAs(admin.codeAcces);
      if (form === "quick") {
        if (scenario === "pending") {
          await db.raw(
            "insert into dossier(name,source) select 'Test '||n, 'onagre' from generate_series(1,21) n",
          );
          await page.goto(list);
          await page
            .locator("#unmatched-dossiers")
            .getByRole("button", { name: "Page suivante" })
            .click();
          await expect(page).toHaveURL(/unmatchedPage=2/u);
        } else {
          await page.goto(existingUrl);
          await expect(page.locator("#project-name")).toHaveValue("Projet Loire");
          await page.getByRole("link", { name: "Retour", exact: true }).click();
        }
        await fillQuickForm(page);
      } else await fillFullForm(page);

      const endpoint =
        E2E_ADMIN_BASE_URL + (form === "quick" ? "/api/dossiers/minimal" : "/api/dossiers");
      const started = Promise.withResolvers<number>();
      const release = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      await page.route(endpoint, async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        const response = await route.fetch();
        started.resolve(response.status());
        await release.promise;
        await route.fulfill({ response });
      });
      const project = page.locator("#project-name");
      const feedback = page.locator("header.sticky").getByRole("status");
      try {
        await page.getByRole("button", { name: "Créer le dossier", exact: true }).click();
        expect(await started.promise).toBe(201);
        if (scenario === "pending") {
          const loading = Promise.withResolvers<void>();
          await page.route("**/dossiers/__data.json*", async (route) => {
            loading.resolve();
            await resume.promise;
            await route.continue();
          });
          if (form === "quick") await page.evaluate(() => history.back());
          else await page.getByRole("link", { name: "Retour aux dossiers", exact: true }).click();
          await loading.promise;
        } else if (scenario === "leave") {
          if (form === "quick") await page.goBack();
          else {
            await page.getByRole("link", { name: "Retour", exact: true }).click();
            await page
              .getByRole("listitem")
              .getByRole("link", { name: /Projet Loire/u })
              .click();
          }
          await expect(project).toHaveValue("Projet Loire");
          await project.fill("Brouillon Loire");
        }
        const requests: string[] = [];
        page.on("request", (request) => requests.push(request.url()));
        const saved = page.waitForResponse(
          (response) => response.url() === endpoint && response.request().method() === "POST",
        );
        release.resolve();
        const { id } = await (await saved).json();
        if (scenario === "pending") {
          const label = form === "quick" ? "Création…" : "Dossier créé";
          await expect(page.getByRole("button", { name: label, exact: true })).toBeDisabled();
          resume.resolve();
        }
        if (scenario === "pending" && form === "full") {
          await expect(page).toHaveURL(list);
          await expect(feedback).toBeEmpty();
        } else if (scenario === "leave") {
          // Keep working in the editor after the response, giving any late navigation time to finish.
          await page.getByRole("tab", { name: "Accès au dossier" }).click();
          await page.getByRole("tab", { name: "Dossier", exact: true }).click();
          await expect(page).toHaveURL(existingUrl);
          await expect(project).toHaveValue("Brouillon Loire");
          await expect(feedback).toBeEmpty();
          expect(requests.some((url) => url.startsWith(list + "/" + id + "/__data.json"))).toBe(
            false,
          );
        } else {
          await expect(page).toHaveURL(list + "/" + id);
          await expect(feedback).toHaveText("Dossier créé");
          await expect(project).toHaveValue("Projet Seine");
        }
        expect(await db("dossier").where({ name: "Projet Seine" }).pluck("id")).toEqual([id]);
      } finally {
        release.resolve();
        resume.resolve();
      }
    });
  }
}
