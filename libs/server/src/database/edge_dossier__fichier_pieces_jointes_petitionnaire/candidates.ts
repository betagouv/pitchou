import findCandidateFichiersToDownload from "@pitchou/common/findCandidateFichiersToDownload.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { DossierDS88444 } from "@pitchou/types/demarche-numerique/apiSchema.ts";
import type { ChampDescriptor } from "@pitchou/types/demarche-numerique/schema.ts";
import type { DossierDemarcheNumerique88444 } from "@pitchou/types/demarche-numerique/Demarche88444.ts";
type FormField = keyof DossierDemarcheNumerique88444;

export type ExpectedFiles = { count: number; keys: Set<string> };

// Different names can share the same bytes. Size is checked separately for repairs.
export function attachmentKey(name: string, checksum: string) {
  return JSON.stringify([name, checksum]);
}

export function collectExpectedFiles(
  dossiersDS: DossierDS88444[],
  dossierIdByDS_number: Map<DossierDS88444["number"], DossierId>,
  pitchouKeyToChampDS: Map<FormField, ChampDescriptor["id"]>,
  fieldsWithPiecesJointes: FormField[],
) {
  const expected = new Map<DossierId, ExpectedFiles>();
  for (const { number } of dossiersDS) {
    const id = dossierIdByDS_number.get(number);
    if (id !== undefined) expected.set(id, { count: 0, keys: new Set() });
  }

  for (const field of fieldsWithPiecesJointes) {
    const fieldId: ChampDescriptor["id"] | undefined = pitchouKeyToChampDS.get(field);
    if (!fieldId) {
      throw new Error(`fieldId for ${field} is undefined`);
    }
    for (const [number, files] of findCandidateFichiersToDownload(dossiersDS, fieldId)) {
      const id = dossierIdByDS_number.get(number);
      if (id === undefined) continue;
      const dossier = expected.get(id)!;
      // The downloader returns one ID per occurrence, including cached files repeated across fields.
      dossier.count += files.length;
      for (const file of files) dossier.keys.add(attachmentKey(file.filename, file.checksum));
    }
  }

  return expected;
}
