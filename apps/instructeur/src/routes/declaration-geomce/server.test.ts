import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GET } from "./+server.ts";
import { generateDeclarationGeoMCE } from "@pitchou/server/database/geomce.ts";
import { verifySecretGeoMCE } from "@pitchou/server/database/capability_geomce.ts";

vi.mock("@pitchou/server/database/geomce.ts", () => ({
  generateDeclarationGeoMCE: vi.fn(),
}));
vi.mock("@pitchou/server/database/capability_geomce.ts", () => ({
  verifySecretGeoMCE: vi.fn(),
}));
vi.mock("@pitchou/server/database/dossier.ts", () => ({}));

function declaration(query = "?secret=synthetic") {
  const url = new URL("http://localhost/declaration-geomce" + query);
  return GET({ url } as Parameters<typeof GET>[0]);
}

beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.restoreAllMocks());

test("returns declarations when the capability is valid", async () => {
  vi.mocked(generateDeclarationGeoMCE).mockResolvedValue([]);
  const response = await declaration();
  expect(await response.json()).toEqual([]);
});

test("rejects an invalid capability before generating a declaration", async () => {
  vi.mocked(verifySecretGeoMCE).mockRejectedValue(new Error("synthetic private capability"));
  await expect(declaration()).rejects.toMatchObject({
    status: 403,
    body: { message: "Le paramètre « secret » est invalide. Contactez l’équipe Pitchou." },
  });
  expect(generateDeclarationGeoMCE).not.toHaveBeenCalled();
});

test("responds to an unexpected generation error and keeps details out of the response and log", async () => {
  vi.mocked(generateDeclarationGeoMCE).mockRejectedValue(new Error("synthetic private dossier"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});

  await expect(declaration()).rejects.toMatchObject({
    status: 500,
    body: { message: "Impossible de générer la déclaration GeoMCE." },
  });
  expect(log.mock.calls).toEqual([["Échec de la génération de la déclaration GeoMCE."]]);

  vi.mocked(generateDeclarationGeoMCE).mockResolvedValue([]);
  expect((await declaration()).status).toBe(200);
});
