import * as XLSX from "xlsx";
import { motifDerogationOptions } from "@pitchou/common/dossierFormOptions.ts";
import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { chooseInSelect } from "../helpers/select.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

const windActivity = "Production énergie renouvelable - Éolien -  Suivi mortalité";

const attachmentInputs = [
  "wind-farm-plan-files",
  "eolien-protocol-files",
  "intervenant-cv-0",
  "supplemental-files",
];

for (const permission of ["admin:dossiers:species", "admin:dossiers:files"] as const) {
  test(`dossier upload controls respect ${permission} independently`, async ({
    page,
    db,
    loginAs,
  }) => {
    const editor = await createInstructeurWithCapToGroup(db);
    await db("auth_permission").insert([
      { user_id: editor.id, permission: "admin:access" },
      { user_id: editor.id, permission: "admin:dossiers:update" },
      { user_id: editor.id, permission },
    ]);
    const dossier = await createDossier(db, {
      source: "pitchou",
      demarche_number: null,
      primary_department: "75",
      main_activite: windActivity,
      motif_derogation: motifDerogationOptions[4],
      scientifique_previous_assessment: true,
      scientifique_mortality_measures_taken: true,
    });
    await loginAs(editor.codeAcces);
    await page.goto(E2E_ADMIN_BASE_URL + "/dossiers/" + dossier.id);
    await page.locator('label[for="scientific-request-type-0"]').click();
    const attachments = permission === "admin:dossiers:files";
    for (const id of attachmentInputs) {
      const input = page.locator("#" + id);
      const zone = page.locator("[role=group]").filter({ has: input });
      await zone.evaluate((element, name) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(["%PDF-1.4"], name, { type: "application/pdf" }));
        element.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer }));
      }, id + ".pdf");
      await expect(input).toBeEnabled({ enabled: attachments });
      await expect(zone.getByText(/Faites glisser/u)).toHaveCount(attachments ? 1 : 0);
      await expect(
        zone.getByRole("button", { name: "Choisir des fichiers", exact: true }),
      ).toBeEnabled({ enabled: attachments });
      await expect(page.getByText(id + ".pdf", { exact: true })).toHaveCount(attachments ? 1 : 0);
    }
    for (const id of ["purpose-files", "previous-assessment-files", "mortality-measure-files"]) {
      await expect(page.locator("#" + id)).toBeEnabled({ enabled: attachments });
    }
    await expect(page.locator("#species-file")).toBeEnabled({ enabled: !attachments });
    await expect(page.locator("#species-file-button")).toBeEnabled({ enabled: !attachments });
    await page.locator('label[for="demandeur-physical"]').click();
    await page.locator("#physical-last-name").fill("Martin");
    await page.locator("#physical-first-names").fill("Camille");
    const header = page.locator("header.sticky");
    await header.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(header.getByRole("status")).toHaveText("Dossier enregistré");
  });
}

test("dossier creation includes file selection without separate edit permissions", async ({
  page,
  db,
  loginAs,
}) => {
  const creator = await createInstructeurWithCapToGroup(db);
  await db("auth_permission").insert([
    { user_id: creator.id, permission: "admin:access" },
    { user_id: creator.id, permission: "admin:dossiers:create" },
  ]);
  await loginAs(creator.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/dossiers/nouveau");
  await chooseInSelect(page.locator("#main-activite"), windActivity);
  await expect(page.locator("#species-file-button")).toBeEnabled();
  const plan = page.locator("#wind-farm-plan-files");
  await expect(plan).toBeEnabled();
  await plan.setInputFiles({
    name: "plan.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  await expect(page.getByText("plan.pdf", { exact: true })).toBeVisible();
});

test("dropping text keeps pending attachments through save and reload", async ({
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
    main_activite: windActivity,
  });
  await loginAs(admin.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/dossiers/" + dossier.id);
  await page.locator('label[for="demandeur-physical"]').click();
  await page.locator("#physical-last-name").fill("Martin");
  await page.locator("#physical-first-names").fill("Camille");

  for (const id of attachmentInputs) {
    const input = page.locator("#" + id);
    const name = id + ".pdf";
    await input.setInputFiles({
      name,
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4"),
    });
    const selection = page.getByText(name, { exact: true });
    await expect(selection).toBeVisible();
    await page
      .locator("[role=group]")
      .filter({ has: input })
      .evaluate((zone) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.setData("text/plain", "Texte déplacé");
        zone.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer }));
      });
    await expect(selection).toBeVisible();
  }
  const header = page.locator("header.sticky");
  await header.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(header.getByRole("status")).toHaveText("Dossier enregistré");
  await page.reload();
  for (const id of attachmentInputs) {
    await expect(page.getByRole("cell", { name: id + ".pdf", exact: true })).toHaveCount(1);
  }
});

test("hiding the species field before saving keeps the existing spreadsheet", async ({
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
    main_activite: "Autre",
  });
  await loginAs(admin.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/dossiers/" + dossier.id);
  await page.locator('label[for="demandeur-physical"]').click();
  await page.locator("#physical-last-name").fill("Martin");
  await page.locator("#physical-first-names").fill("Camille");
  await page.locator('label[for="request-context-3"]').click();
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["CD_REF"], [123]]), "Oiseau");
  const spreadsheet = {
    name: "original.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }),
  };
  const input = page.locator("#species-file");
  const header = page.locator("header.sticky");
  const save = header.getByRole("button", { name: "Enregistrer", exact: true });
  await input.setInputFiles(spreadsheet);
  await save.click();
  await expect(header.getByRole("status")).toHaveText("Dossier enregistré");
  const saved = await db("dossier").where({ id: dossier.id }).first("especes_impactees");
  expect(saved.especes_impactees).toBeTruthy();

  await input.setInputFiles({ ...spreadsheet, name: "remplacement.xlsx" });
  await expect(page.getByText(/Fichier sélectionné : remplacement.xlsx/u)).toBeVisible();
  await page.locator('label[for="request-context-1"]').click();
  await expect(input).toHaveCount(0);
  const uploads: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/fichiers/upload-url")) uploads.push(request.url());
  });
  const response = page.waitForResponse(E2E_ADMIN_BASE_URL + "/api/dossiers/" + dossier.id);
  await save.click();
  expect((await response).ok()).toBe(true);
  expect(await db("dossier").where({ id: dossier.id }).first("especes_impactees")).toEqual(saved);
  expect(uploads).toEqual([]);
});
