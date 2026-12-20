import { especesImpacteesFromFichierOdsArrayBuffer } from "#lib/dossier/dossier.ts";
import { maxSpeciesFileBytes } from "@pitchou/common/especes/spreadsheetLimits.ts";
import { formatFileSize } from "@pitchou/common/fileSize.ts";

import type { DossierFull } from "@pitchou/types/API_Pitchou.ts";
import type { AnomalieFichierEspeces } from "@pitchou/types/especesImpact.d.ts";

const EXPECTED_EXTENSIONS = [".ods", ".xlsx"];
const unavailable = "Le fichier est indisponible. Réessayez plus tard.";
const tooLarge = `Le fichier dépasse la limite de ${formatFileSize(maxSpeciesFileBytes)} pour la vérification automatique. Vous pouvez télécharger le fichier original pour le vérifier manuellement.`;

export function anomaliesFichierEspeces(
  dossier: DossierFull,
): Promise<AnomalieFichierEspeces[]> | undefined {
  const fichier = dossier.especesImpactees.sourceFile;
  if (!fichier?.url) return undefined;
  const extension = `.${fichier.name?.split(".").pop()}`;
  if (!EXPECTED_EXTENSIONS.includes(extension)) {
    return Promise.resolve([
      {
        message: `le fichier « ${fichier.name} » n’est ni un ${EXPECTED_EXTENSIONS.join(" ni un ")} : il n’a pas pu être lu`,
      },
    ]);
  }
  return checkSpreadsheet(fichier.url);
}

async function checkSpreadsheet(url: string): Promise<AnomalieFichierEspeces[]> {
  const file = await fetch(url)
    .then(readSpreadsheet)
    .catch(() => unavailable);
  if (typeof file === "string") return [{ message: file, ligneIgnoree: false }];
  const { anomalies } = await especesImpacteesFromFichierOdsArrayBuffer(file);
  return anomalies;
}

async function readSpreadsheet(response: Response): Promise<ArrayBuffer | string> {
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    return unavailable;
  }
  const reader = response.body.getReader();
  try {
    if (Number(response.headers.get("content-length")) > maxSpeciesFileBytes) {
      await reader.cancel();
      return tooLarge;
    }

    // The header can be missing or describe compressed bytes. Count the decoded stream too.
    let bytes = new Uint8Array(0);
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        if (size === 0) return unavailable;
        return size === bytes.length ? bytes.buffer : bytes.buffer.slice(0, size);
      }
      const next = size + value.byteLength;
      if (next > maxSpeciesFileBytes) {
        await reader.cancel();
        return tooLarge;
      }
      if (next > bytes.length) {
        const capacity = Math.min(maxSpeciesFileBytes, Math.max(next, bytes.length * 2));
        const grown = new Uint8Array(capacity);
        grown.set(bytes);
        bytes = grown;
      }
      bytes.set(value, size);
      size = next;
    }
  } finally {
    reader.releaseLock();
  }
}
