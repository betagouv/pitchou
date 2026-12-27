import queryGraphQL from "./queryGraphQL.ts";

import { pendingDeletedDossiersQuery, deletedDossiersQuery } from "./graphQLqueries.ts";
import type { DeletedDossier } from "@pitchou/types/demarche-numerique/apiSchema.ts";

const queries = {
  deletedDossiers: deletedDossiersQuery,
  pendingDeletedDossiers: pendingDeletedDossiersQuery,
};

async function getDeletedDossiersList(
  token: string,
  demarcheNumber: number,
  field: keyof typeof queries,
): Promise<DeletedDossier[]> {
  const dossiers: DeletedDossier[] = [];
  const cursors = new Set<string>();
  let after: string | undefined;
  while (true) {
    const result = await queryGraphQL(token, queries[field], {
      demarcheNumber,
      deletedFirst: 100,
      deletedAfter: after,
    });
    const { nodes, pageInfo } = result.demarche[field];
    dossiers.push(...nodes);
    // A partial deletion list could let a deleted dossier through to import.
    const { hasNextPage, endCursor } = pageInfo ?? {};
    if (hasNextPage === false) return dossiers;
    if (
      hasNextPage !== true ||
      typeof endCursor !== "string" ||
      !endCursor.trim() ||
      cursors.has(endCursor)
    ) {
      throw new Error(`Invalid deletion pagination for ${field}`);
    }
    after = endCursor;
    cursors.add(endCursor);
  }
}

export default function getAllDeletedDossiers(token: string, demarcheNumber: number) {
  return Promise.all([
    getDeletedDossiersList(token, demarcheNumber, "deletedDossiers"),
    getDeletedDossiersList(token, demarcheNumber, "pendingDeletedDossiers"),
  ]).then((results) => results.flat());
}
