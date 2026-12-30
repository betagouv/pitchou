import type { Knex } from "knex";
import type { UserId } from "@pitchou/types/permissions.ts";
import { directDatabaseConnection } from "../../database.ts";

/**
 * Date of the oldest login event still stored. The weekly purge (see cron.json) deletes
 * events older than 50 weeks, so the actual first login may be earlier.
 */
export async function getFirstLoginDate(
  userId: UserId,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<Date | null> {
  const row = await databaseConnection("evenement_metrique")
    .where({ personne: userId, evenement: "seConnecter" })
    .min("date as date")
    .first();
  return row?.date ?? null;
}
