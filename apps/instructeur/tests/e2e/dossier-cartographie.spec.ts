import { test, expect } from "../fixtures/playwright.ts";
import {
  createDossier,
  createInstructeurWithCapToGroup,
  createInstructeurWithDossier,
} from "../factories/index.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

test.beforeEach(async ({ page }) => {
  // Serve a local transparent tile so IGN availability cannot affect map initialization.
  const tile = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  await page.route("https://data.geopf.fr/**", (route) =>
    route.fulfill({ contentType: "image/png", body: tile }),
  );
});

test("la cartographie affiche la carte interactive après ouverture et réouverture", async ({
  page,
  db,
  loginAs,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const { codeAcces, dossier } = await createInstructeurWithDossier(db);
  await db("dossier")
    .where({ id: dossier.id })
    .update({
      projet_map: JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [2, 46],
                  [2.1, 46],
                  [2.1, 46.1],
                  [2, 46],
                ],
              ],
            },
          },
        ],
      }),
    });

  await loginAs(codeAcces);
  await page.goto(`/dossier/${dossier.id}?tab=detail-du-projet`);
  const accordion = page.getByRole("button", { name: "Cartographie du projet", exact: true });
  const canvas = page.locator(".maplibregl-canvas");
  await expect(canvas).toHaveCount(0);

  // Reopening also exercises WebGL cleanup and creation of a fresh map.
  for (let opening = 0; opening < 2; opening++) {
    await accordion.click();
    await expect(canvas).toBeVisible();
    await expect(page.locator(".maplibregl-ctrl-zoom-in")).toBeVisible();
    await expect(page.locator(".maplibregl-ctrl-zoom-out")).toBeVisible();
    await expect(page.locator(".maplibregl-ctrl-compass")).toBeVisible();
    await expect(page.getByText(/1\s*zone tracée/u)).toBeVisible();
    await page.locator(".maplibregl-ctrl-zoom-in").click();
    await accordion.click();
    await expect(canvas).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("Admin saves the selected parcel after the lookup completes", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  const { id } = await createDossier(db, {
    source: "pitchou",
    demarche_number: null,
    primary_department: "75",
  });
  await loginAs(admin.codeAcces);
  await page.goto(E2E_ADMIN_BASE_URL + "/dossiers/" + id);
  await page.locator('label[for="demandeur-physical"]').click();
  await page.locator("#physical-last-name").fill("Martin");
  await page.locator("#physical-first-names").fill("Camille");
  const parcel = {
    type: "Feature",
    properties: { idu: "test", numero: "12" },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [1, 45],
          [4, 45],
          [4, 48],
          [1, 48],
          [1, 45],
        ],
      ],
    },
  };
  const release = Promise.withResolvers<void>();
  const endpoint = "https://apicarto.ign.fr/api/cadastre/parcelle**";
  await page.route(endpoint, async (route) => {
    await release.promise;
    await route.fulfill({ json: { features: [parcel] } });
  });
  let updates = 0;
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url() === E2E_ADMIN_BASE_URL + "/api/dossiers/" + id)
      updates++;
  });
  const header = page.locator("header.sticky");
  const save = header.getByRole("button", { name: "Enregistrer", exact: true });
  try {
    await page.getByRole("button", { name: "Parcelle cadastrale", exact: true }).click();
    const request = page.waitForRequest(endpoint);
    await page.locator(".maplibregl-canvas").click();
    await request;
    await expect(save).toBeDisabled();
    await page
      .locator("#dossier-admin-edit-form")
      .evaluate((form: HTMLFormElement) => form.requestSubmit());
  } finally {
    release.resolve();
  }
  await expect(page.getByText(/Parcelle n° 12/u)).toBeVisible();
  await save.click();
  await expect(header.getByRole("status")).toHaveText("Dossier enregistré");
  expect(updates).toBe(1);
  const dossier = await db("dossier").where({ id }).first("projet_map");
  expect(dossier?.projet_map).toMatchObject({ features: [{ properties: { idu: "test" } }] });
});
