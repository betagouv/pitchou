import { expect, test, vi } from "vitest";
import { assertSpeciesSpreadsheet } from "@pitchou/common/especesUtils.ts";
import { loadPendingUploadContent } from "@pitchou/server/database/fichier_upload.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";
import { maxSpeciesFileBytes } from "#lib/speciesFile.ts";
import { validateSpeciesUpload } from "./speciesUpload.ts";

vi.mock("@pitchou/common/especesUtils.ts", () => ({ assertSpeciesSpreadsheet: vi.fn() }));
vi.mock("@pitchou/server/database/fichier_upload.ts", () => ({
  loadPendingUploadContent: vi.fn(),
}));

const upload = {
  scope: { app: "admin", userId: 1 } as const,
  id: "00000000-0000-4000-8000-000000000001" as FileId,
  name: "especes.ods",
};

test("keeps the exact bytes inspected by the species validator", async () => {
  const pending = Buffer.from("!spreadsheet!").subarray(1, 12);
  vi.mocked(loadPendingUploadContent).mockResolvedValue(pending);
  const validated = await validateSpeciesUpload(upload);
  pending.fill(0);

  expect(loadPendingUploadContent).toHaveBeenCalledWith(upload, maxSpeciesFileBytes);
  expect(assertSpeciesSpreadsheet).toHaveBeenLastCalledWith(
    new TextEncoder().encode("spreadsheet").buffer,
    "ods",
  );
  expect(validated.bytes).toEqual(Buffer.from("spreadsheet"));
  expect(validated.mediaType).toBe("application/vnd.oasis.opendocument.spreadsheet");
});

test("checks an uppercase XLSX extension against the workbook before assigning its media type", async () => {
  vi.mocked(loadPendingUploadContent).mockResolvedValue(Buffer.from("spreadsheet"));
  const validated = await validateSpeciesUpload({ ...upload, name: "especes.XLSX" });
  expect(assertSpeciesSpreadsheet).toHaveBeenLastCalledWith(expect.any(ArrayBuffer), "xlsx");
  expect(validated.mediaType).toBe(
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
});

test("asks the user to retry when storage stops responding", async () => {
  vi.mocked(loadPendingUploadContent).mockRejectedValueOnce(
    new DOMException("Aborted", "AbortError"),
  );
  await expect(validateSpeciesUpload(upload)).rejects.toMatchObject({
    status: 504,
    body: { message: "La lecture du tableur a pris trop de temps. Veuillez réessayer." },
  });
});

test("rejects an invalid spreadsheet before registration", async () => {
  vi.mocked(loadPendingUploadContent).mockResolvedValue(Buffer.from("invalid"));
  vi.mocked(assertSpeciesSpreadsheet).mockRejectedValueOnce(new TypeError("Tableur invalide"));
  await expect(validateSpeciesUpload(upload)).rejects.toMatchObject({
    status: 400,
    body: { message: "Tableur invalide" },
  });
});
