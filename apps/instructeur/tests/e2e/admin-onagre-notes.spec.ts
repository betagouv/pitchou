import { createDossier, createInstructeurWithCapToGroup } from "../factories/index.ts";
import { expect, test } from "../fixtures/playwright.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

const simulationEnabled = process.env.PUBLIC_PITCHOU_ENV === "staging";

test("the Onagre notes tab lists notes by category when the dossier has some", async ({
  page,
  db,
  loginAs,
}) => {
  const administrator = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({
    user_id: administrator.id,
    bundle: "administrateur",
  });
  const withNote = await createDossier(db, {
    name: "Projet Onagre",
    source: "onagre",
    demarche_number: null,
  });
  const withoutNote = await createDossier(db, {
    name: "Projet sans note",
    source: "onagre",
    demarche_number: null,
  });
  await db("onagre_dossier_note").insert({
    dossier: withNote.id,
    kind: "species_precision",
    source_key: "onagre-national:demandes:990001:species-review",
    content: "Onagre · Précisions sur les espèces et impacts\n\nMilvus milvus — Capture",
  });
  await loginAs(administrator.codeAcces);

  await page.goto(`${E2E_ADMIN_BASE_URL}/dossiers/${withoutNote.id}`);
  await expect(page.getByRole("tab", { name: "Dossier", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Notes Onagre", exact: true })).toHaveCount(0);

  await page.goto(`${E2E_ADMIN_BASE_URL}/dossiers/${withNote.id}`);
  const accessTab = page.getByRole("tab", { name: "Accès au dossier", exact: true });
  const onagreTab = page.getByRole("tab", { name: "Notes Onagre", exact: true });
  await expect(page.getByRole("tablist").getByRole("tab")).toHaveText(
    simulationEnabled
      ? ["Dossier", "Accès au dossier", "Notes Onagre", "Simulation"]
      : ["Dossier", "Accès au dossier", "Notes Onagre"],
  );
  await accessTab.click();
  await accessTab.focus();
  await page.keyboard.press("ArrowRight");
  await expect(onagreTab).toBeFocused();
  await expect(onagreTab).toHaveAttribute("aria-selected", "true");
  const panel = page.getByRole("tabpanel");
  await expect(
    panel.getByRole("heading", { name: "Espèces et impacts", exact: true }),
  ).toBeVisible();
  await expect(panel.getByText("Milvus milvus — Capture", { exact: false })).toBeVisible();
  await expect(panel.getByText("Onagre · Précisions", { exact: false })).toHaveCount(0);
  expect(
    await panel
      .getByText("Milvus milvus — Capture", { exact: false })
      .evaluate((node) => getComputedStyle(node).whiteSpace),
  ).toBe("pre-wrap");
});
