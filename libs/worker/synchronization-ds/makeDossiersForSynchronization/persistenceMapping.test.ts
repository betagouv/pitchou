import { afterEach, expect, test, vi } from "vitest";
import { decryptDossiersAdditionalData } from "@pitchou/server/demarche-numerique/encryptDecryptDossiersAdditionalData.ts";
import { makeChampsDossierForInitialization } from "./persistenceMapping.ts";
import type { DossierDS88444 } from "@pitchou/types/demarche-numerique/apiSchema.ts";

vi.mock("@pitchou/server/demarche-numerique/encryptDecryptDossiersAdditionalData.ts", () => ({
  decryptDossiersAdditionalData: vi.fn(),
}));

afterEach(() => vi.restoreAllMocks());

const dossier = {
  number: 42,
  dateDepot: "2026-07-15",
  champs: [
    {
      label: "NE PAS MODIFIER - Données techniques associées à votre dossier",
      stringValue: "encrypted",
    },
  ],
} as unknown as DossierDS88444;

const initialize = () =>
  makeChampsDossierForInitialization(dossier, 88444, new Map(), new Map(), () => ({}));

test.each([
  [{ depot_date: null, ddep_depot_date: "2025-03-15" }, null],
  [{ ddep_depot_date: "2025-03-15" }, "2026-07-15"],
  [{ depot_date: "2024-01-15" }, "2024-01-15"],
])(
  "preserves explicit unknown and historical deposits when initializing from DN: %j",
  async (additional, expected) => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.mocked(decryptDossiersAdditionalData).mockResolvedValue(
      JSON.stringify({ dossier: additional }),
    );
    const result = await initialize();
    expect(result.dossier.depot_date).toBe(expected);
    expect(result.dossier.ddep_depot_date).toBeNull();
    expect(log).not.toHaveBeenCalled();
  },
);

test("unreadable additional data falls back to the original dossier fields with a safe warning", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.mocked(decryptDossiersAdditionalData).mockResolvedValue("Synthetic private dossier data");
  const result = await initialize();
  expect(result.dossier.depot_date).toBe(dossier.dateDepot);
  expect(warn).toHaveBeenCalledExactlyOnceWith(
    "Les données supplémentaires d’un dossier n’ont pas pu être déchiffrées ou lues.",
  );
});
