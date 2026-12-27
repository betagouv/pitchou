import type { Knex } from "knex";
import { directDatabaseConnection } from "../../database.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import { DossierNotCreatedInPitchouError } from "./errors.ts";
import { getDossierSyncStatus } from "./policy.ts";
import { deleteUnreferencedDossierPersonnes } from "./relations.ts";
import { deleteDossiersWithPersonnesPhysiques } from "../personne_physique.ts";

export async function deleteDossierFromAdmin(
  dossierId: DossierId,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<void> {
  await databaseConnection.transaction(async (trx) => {
    if (!(await getDossierSyncStatus(dossierId, trx)).createdInPitchou) {
      throw new DossierNotCreatedInPitchouError(dossierId);
    }
    const dossier = await trx("dossier")
      .select("demandeur_personne_physique")
      .where({ id: dossierId })
      .first();
    await deleteDossiersWithPersonnesPhysiques(trx("dossier").where({ id: dossierId }), trx);
    if (dossier)
      await deleteUnreferencedDossierPersonnes([dossier.demandeur_personne_physique], trx);
  });
}
