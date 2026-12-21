import { maxSpeciesFileBytes } from "@pitchou/common/especes/spreadsheetLimits.ts";

export { maxSpeciesFileBytes };

export const unsupportedSpeciesFormat = "Le fichier doit être un tableur au format ODS ou XLSX.";

export function speciesFileFormat(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".ods")) return "ods";
  if (lower.endsWith(".xlsx")) return "xlsx";
}

/**
 * Checks the name and, when known, the size of a species spreadsheet. The
 * browser passes its File; the server only knows the name at that point.
 */
export function speciesFileError(file: { name: string; size?: number }): string | null {
  if (file.size === 0) return "Le fichier est vide.";
  if (!speciesFileFormat(file.name)) return unsupportedSpeciesFormat;
  if (file.size !== undefined && file.size > maxSpeciesFileBytes) {
    return "Le fichier tableur est trop volumineux.";
  }
  return null;
}

export function speciesFileMediaType(format: "ods" | "xlsx"): string {
  return format === "ods"
    ? "application/vnd.oasis.opendocument.spreadsheet"
    : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
}
