import { motifDerogationOptions } from "@pitchou/common/dossierFormOptions.ts";
import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

const pdf = (name: string) => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.4 " + name),
});

test("reopened scientific file inputs show the attachments that will be saved", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  const dossier = await createDossier(db, {
    source: "pitchou",
    demarche_number: null,
    primary_department: "75",
    main_activite: "Production énergie renouvelable - Éolien -  Suivi mortalité",
    motif_derogation: motifDerogationOptions[4],
    scientifique_previous_assessment: true,
    scientifique_mortality_measures_taken: true,
  });
  await loginAs(admin.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/dossiers/" + dossier.id);
  await page.locator('label[for="demandeur-physical"]').click();
  await page.locator("#physical-last-name").fill("Martin");
  await page.locator("#physical-first-names").fill("Camille");

  const scientificType = "scientific-request-type-0";
  const toggle = (id: string) => page.locator('label[for="' + id + '"]').click();
  await toggle(scientificType);
  const fields = [
    ["purpose-files", scientificType, scientificType],
    ["previous-assessment-files", "previous-assessment-non", "previous-assessment-oui"],
    ["mortality-measure-files", "mortality-measures-non", "mortality-measures-oui"],
  ] as const;
  for (const [id, hide, show] of fields) {
    const input = page.locator("#" + id);
    const names = [id + "-1.pdf", id + "-2.pdf"];
    await input.setInputFiles(names.map(pdf));
    await toggle(hide);
    await expect(input).toHaveCount(0);
    await toggle(show);
    await expect(input).toBeVisible();
    const selected = await input.evaluate((node: HTMLInputElement) =>
      Array.from(node.files ?? [], (file) => file.name),
    );
    expect(selected).toEqual(names);
  }
  const header = page.locator("header.sticky");
  await header.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(header.getByRole("status")).toHaveText("Dossier enregistré");
  for (const [id] of fields) {
    await expect(page.locator("#" + id)).toHaveValue("");
    for (const suffix of ["-1.pdf", "-2.pdf"]) {
      await expect(page.getByRole("cell", { name: id + suffix, exact: true })).toHaveCount(1);
    }
  }
});
