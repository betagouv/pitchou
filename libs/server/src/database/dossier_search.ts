import type { Knex } from "knex";

import { directDatabaseConnection } from "../database.ts";

import type { AuthUser as Personne } from "@pitchou/types/permissions.ts";

export async function addDossierSearch(
  personneId: Personne["id"],
  text: string,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
) {
  await databaseConnection("dossier_search").insert({
    personne: personneId,
    text: text.trim(),
  });
}

/** Returns the user's three most recent distinct searches. */
export async function getRecentSearchesForUser(
  userId: number,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<string[]> {
  // Match the search bar's case-insensitive suggestions while keeping the latest spelling.
  const latestPerTerm = databaseConnection("dossier_search")
    .where("personne", userId)
    .select("text", "date", "id", databaseConnection.raw("lower(text) as term"))
    .distinctOn("term")
    .orderBy("term")
    .orderBy("date", "desc")
    .orderBy("id", "desc");

  return databaseConnection
    .from(latestPerTerm.as("recent"))
    .orderBy("date", "desc")
    .orderBy("id", "desc")
    .limit(3)
    .pluck("text");
}
