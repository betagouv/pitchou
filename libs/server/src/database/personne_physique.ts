import type { Knex } from "knex";
import { updateNotifications } from "../dossierNotificationEmails/history.ts";
import { lockDossierAccess } from "../dossierRouting.ts";
import { collectDossierFichierIds, deleteFichiersWithoutOtherReferences } from "./fichier.ts";

import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { PersonnePhysiqueId } from "@pitchou/types/database/public/PersonnePhysique.ts";

/**
 * Deletes the given dossiers, then their unreferenced files and personnes physiques
 * (porteur and acteurs). Entreprises are shared, so they are kept.
 */
export async function deleteDossiersWithPersonnesPhysiques(
  dossiers: Knex.QueryBuilder,
  trx: Knex.Transaction,
): Promise<DossierId[]> {
  await lockDossierAccess(trx);
  const ids: DossierId[] = await dossiers
    .clone()
    .orderBy("dossier.id")
    .forUpdate()
    .pluck("dossier.id");
  if (ids.length === 0) return [];
  const fileIds = await collectDossierFichierIds(ids, trx);
  const personnes: { id: PersonnePhysiqueId }[] = await trx
    .select("personne_physique as id")
    .from("dossier_acteur")
    .whereRaw("dossier = ANY(?::integer[])", [ids])
    .union((union) =>
      union
        .select("porteur_de_projet.personne_physique as id")
        .from("dossier")
        .join("porteur_de_projet", "porteur_de_projet.id", "dossier.porteur_de_projet")
        .whereRaw("dossier.id = ANY(?::integer[])", [ids])
        .whereNotNull("porteur_de_projet.personne_physique"),
    );
  await updateNotifications(
    trx,
    (db) =>
      db("email_notification_outbox")
        .whereRaw("dossier = ANY(?::integer[])", [ids])
        .where("status", "pending"),
    { status: "cancelled", claimed_at: null, cancellation_reason: "dossier_deleted" },
  );
  await trx("dossier").whereRaw("id = ANY(?::integer[])", [ids]).delete();
  await trx("projet")
    .whereNotExists(trx("edge_dossier__projet").whereRaw("edge_dossier__projet.projet = projet.id"))
    .delete();
  if (personnes.length > 0) {
    await trx("personne_physique")
      .whereRaw("id = ANY(?::integer[])", [personnes.map(({ id }) => id)])
      .whereNotExists(trx("dossier_acteur").whereRaw("personne_physique = personne_physique.id"))
      .whereNotExists(
        trx("porteur_de_projet").whereRaw(
          "porteur_de_projet.personne_physique = personne_physique.id",
        ),
      )
      .delete();
  }
  await deleteFichiersWithoutOtherReferences(fileIds, trx);
  return ids;
}
