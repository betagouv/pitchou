import { dossierAccessQuery } from "./dossier/access.ts";
import type { Knex } from "knex";
import { directDatabaseConnection } from "./connection.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { PitchouInstructeurCapabilities } from "@pitchou/types/capabilities.ts";
export async function getRelationSuivis(
  dossierListCap: UserId,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
  dossierIds?: DossierId[],
): Promise<ReturnType<PitchouInstructeurCapabilities["listFollowRelations"]>> {
  const rows = await databaseConnection(
    dossierAccessQuery(dossierListCap, databaseConnection, dossierIds).as("access"),
  )
    .select("access.dossier", "personne.email")
    .join("edge_personne_follows_dossier as f", "f.dossier", "access.dossier")
    .join("auth_user as personne", "personne.id", "f.personne")
    .whereNotNull("email")
    .where(function () {
      this.whereNot("access.access", "lecture").orWhere("personne.id", dossierListCap);
    });
  const byEmail = new Map<string, Set<DossierId>>();
  for (const { email, dossier } of rows) {
    const dossierIds = byEmail.get(email) || new Set();
    dossierIds.add(dossier);
    byEmail.set(email, dossierIds);
  }
  return [...byEmail].map(([personneEmail, followedDossierIds]) => ({
    personneEmail,
    followedDossierIds: [...followedDossierIds],
  }));
}
