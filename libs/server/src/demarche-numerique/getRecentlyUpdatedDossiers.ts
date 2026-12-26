// this script gets the dossiers of démarche 88444

import { formatISO } from "date-fns";

import queryGraphQL from "./queryGraphQL.ts";
import { dossiersQuery } from "./graphQLqueries.ts";

function getRecentlyUpdatedDossiersPage(
  token: string,
  demarcheNumber: number,
  updatedSince: Date,
  before?: string,
): Promise<any> {
  return queryGraphQL(token, dossiersQuery, {
    demarcheNumber,

    last: 100,
    updatedSince: formatISO(updatedSince),
    before,
  });
}

export async function getRecentlyUpdatedDossiers(
  token: string,
  demarcheNumber: number,
  updatedSince: Date,
): Promise<any> {
  let dossiers: any[] = [];
  const cursors = new Set<string>();
  let before: string | undefined;

  while (true) {
    const pageQueryStart = Date.now();
    const page = await getRecentlyUpdatedDossiersPage(token, demarcheNumber, updatedSince, before);
    const pageQueryEnd = Date.now();

    const pageDossiers = page.demarche.dossiers.nodes;

    dossiers = pageDossiers.concat(dossiers);

    if (dossiers.length >= 100) {
      const duration = (pageQueryEnd - pageQueryStart) / 1000;
      console.log("dossiers récupérés jusque-là", dossiers.length, `(${duration.toFixed(1)}secs)`);
    }

    const { hasPreviousPage, startCursor } = page.demarche.dossiers.pageInfo ?? {};
    if (hasPreviousPage === false) return dossiers;
    if (
      hasPreviousPage !== true ||
      typeof startCursor !== "string" ||
      !startCursor.trim() ||
      cursors.has(startCursor)
    ) {
      throw new Error("Pagination des dossiers modifiés invalide.");
    }
    cursors.add(startCursor);
    before = startCursor;
  }
}
