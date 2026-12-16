import type { Knex } from "knex";

// Relative imports (not the `$` aliases) so this module also resolves under `tsx`,
// which runs the CLI generator and the seeds.
import { directDatabaseConnection } from "./database.ts";
import { dbRowToEspeceProtegee } from "@pitchou/common/especesUtils.ts";

import type { default as EspeceProtegee } from "@pitchou/types/database/public/EspeceProtegee.ts";
import type {
  EspeceProtegee as EspeceProtegeeDomaine,
  ProtectionDocument,
  StatutProtection,
} from "@pitchou/types/especes.d.ts";

// Re-exported so server consumers can convert rows from the same module they fetch
// them with. The implementation is knex-free and lives in `commun` so the front-end
// can reuse it on rows received from the API.
export { dbRowToEspeceProtegee };
export {
  deleteEspeceProtegeeModification,
  getEspecesProtegeesModifications,
  listEspeceProtegeeModifications,
  upsertEspeceProtegeeModification,
  validatePatchModification,
} from "./especeProtegeeModification.ts";
export type {
  EspeceProtegeeModificationAdmin,
  PatchModification,
} from "./especeProtegeeModification.ts";

export type EspeceProtegeeAvecStatutsProtection = EspeceProtegee & {
  statuts_protection: StatutProtection[];
};

type EspeceByCD_REF = Map<EspeceProtegeeDomaine["CD_REF"], EspeceProtegeeDomaine>;

const especeByCD_REFByConnection = new WeakMap<Knex.Transaction | Knex, Promise<EspeceByCD_REF>>();

export function loadEspeceByCD_REF(
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<EspeceByCD_REF> {
  let promise = especeByCD_REFByConnection.get(databaseConnection);

  if (!promise) {
    promise = getEspecesProtegeesWithoutDocuments(databaseConnection)
      .then((rows) => new Map(rows.map((row) => [row.cd_ref, dbRowToEspeceProtegee(row)])))
      .catch((error) => {
        // Don't keep a rejected promise cached
        especeByCD_REFByConnection.delete(databaseConnection);
        throw error;
      });
    especeByCD_REFByConnection.set(databaseConnection, promise);
  }

  return promise;
}

/**
 * Reads the merged `espece_protegee` view (reference table + manual layer fused by
 * SQL) and normalizes the row shape. This is what every public consumer
 * (`/api/especes-protegees`, geomce…) sees.
 */
export async function getEspecesProtegees(
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<EspeceProtegeeAvecStatutsProtection[]> {
  const rows = await getEspecesProtegeesWithoutDocuments(databaseConnection);
  const documentsByCdRef = await getDocumentsProtectionByCdRef(rows, databaseConnection);
  return rows.map((row) => ({
    ...row,
    statuts_protection: row.cd_type_statuts.map((cd_type_statut) => ({
      cd_type_statut: cd_type_statut as StatutProtection["cd_type_statut"],
      documents: documentsByCdRef.get(row.cd_ref)?.get(cd_type_statut) ?? [],
    })),
  }));
}

/** The form and dossier filters only need the merged names, flags and status codes. */
export async function getEspecesProtegeesWithoutDocuments(
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<EspeceProtegee[]> {
  const rows = await databaseConnection<EspeceProtegee>("espece_protegee").select("*");
  return rows.map(normalizeViewRow);
}

/**
 * Normalizes a row read from the `espece_protegee` view. Kanel infers the view
 * columns as non-null, but a view offers no constraints, so we coerce to the defaults
 * the app expects (`[]`, `false`) — consumers always get the effective, non-null shape.
 */
function normalizeViewRow(row: EspeceProtegee): EspeceProtegee {
  return {
    cd_ref: row.cd_ref,
    classification: row.classification,
    noms_scientifiques: row.noms_scientifiques ?? [],
    noms_vernaculaires: row.noms_vernaculaires ?? [],
    cd_type_statuts: row.cd_type_statuts ?? [],
    espece_ministerielle: row.espece_ministerielle ?? false,
    espece_cnpn: row.espece_cnpn ?? false,
    statut_liste_rouge: row.statut_liste_rouge ?? null,
  };
}

type BdcDocumentRow = {
  cd_ref: string;
  cd_type_statut: string;
  cd_doc: string;
  full_citation: string;
  doc_url: string;
};

async function getDocumentsProtectionByCdRef(
  species: EspeceProtegee[],
  databaseConnection: Knex.Transaction | Knex,
): Promise<Map<string, Map<string, ProtectionDocument[]>>> {
  const statuses = new Set(species.flatMap((row) => row.cd_type_statuts));
  if (statuses.size === 0) return new Map();

  // BDC also contains unrelated statuses and repeats documents for taxonomic synonyms.
  // Limit the sort to relevant rows and only send one citation per document to Node.
  const key = ["cd_ref", "cd_type_statut", "cd_doc", "doc_url"];
  const rows: BdcDocumentRow[] = await databaseConnection("espece_bdc_statut")
    .distinctOn(key)
    .select(...key, "full_citation")
    .whereIn("cd_type_statut", [...statuses])
    .whereRaw("cd_ref = any(?::text[])", [species.map((row) => row.cd_ref)])
    .whereNot("doc_url", "")
    .orderBy([...key, "id"]);

  const result = new Map<string, Map<string, ProtectionDocument[]>>();
  for (const row of rows) {
    const byStatut = result.get(row.cd_ref) ?? new Map<string, ProtectionDocument[]>();
    const documents = byStatut.get(row.cd_type_statut) ?? [];
    documents.push({
      cd_doc: row.cd_doc,
      full_citation: row.full_citation,
      doc_url: row.doc_url,
    });
    byStatut.set(row.cd_type_statut, documents);
    result.set(row.cd_ref, byStatut);
  }
  return result;
}
