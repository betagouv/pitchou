import type { Page } from "@playwright/test";
import { chooseInSelect } from "./select.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

export async function fillQuickForm(page: Page) {
  await page.getByRole("button", { name: "Créer un dossier", exact: true }).click();
  await page.locator("#new-dossier-name").fill("Projet Seine");
  await chooseInSelect(page.locator("#new-dossier-groupe"), "75 - Paris");
  await page.locator('label[for="new-porteur-physique"]').click();
  await page.locator("#new-porteur-last-name").fill("Martin");
  await page.locator("#new-porteur-first-names").fill("Camille");
}

export async function fillFullForm(page: Page) {
  await page.goto(E2E_ADMIN_BASE_URL + "/dossiers/nouveau");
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
