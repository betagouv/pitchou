import type { Knex } from "knex";

import { directDatabaseConnection } from "../database.ts";
import { isPersonneMoraleSansSiret } from "@pitchou/common/personneMoraleSansSiret.ts";

import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { EntrepriseSiret } from "@pitchou/types/database/public/Entreprise.ts";
import type { PersonnePhysiqueId } from "@pitchou/types/database/public/PersonnePhysique.ts";
import type { PersonneMoraleSansSiretId } from "@pitchou/types/database/public/PersonneMoraleSansSiret.ts";
import type { PorteurDeProjetId } from "@pitchou/types/database/public/PorteurDeProjet.ts";
import type {
  PorteurDeProjetInitializer,
  PorteurDeProjetPersonneMoraleSansSiret,
} from "@pitchou/types/porteurDeProjet.ts";

type CurrentPorteur = {
  id: DossierId;
  porteur_de_projet: PorteurDeProjetId | null;
  personne_physique: PersonnePhysiqueId | null;
  personne_morale_sans_siret: PersonneMoraleSansSiretId | null;
};

/**
 * Finds the porteur de projet shared by every dossier of this SIRET, or creates it.
 * The entreprise row is created with the SIRET only when it does not exist yet.
 */
async function porteurDeProjetIdForSiret(
  siret: EntrepriseSiret,
  databaseConnection: Knex.Transaction | Knex,
): Promise<PorteurDeProjetId> {
  await databaseConnection("entreprise")
    .insert({ siret, siren: siret.slice(0, 9) })
    .onConflict("siret")
    .ignore();
  const existing = await databaseConnection("porteur_de_projet")
    .select("id")
    .where({ personne_morale: siret })
    .first();
  if (existing) return existing.id;
  const [{ id }] = await databaseConnection("porteur_de_projet")
    .insert({ personne_morale: siret })
    .returning("id");
  return id;
}

async function savePersonneMoraleSansSiret(
  porteur: PorteurDeProjetPersonneMoraleSansSiret,
  before: CurrentPorteur | undefined,
  dossierId: DossierId,
  databaseConnection: Knex.Transaction | Knex,
): Promise<PorteurDeProjetId | null> {
  if (!isPersonneMoraleSansSiret(porteur))
    throw new Error("Invalid personne morale sans SIRET porteur de projet");
  const values = { name: porteur.name, address: porteur.address, siren: porteur.siren };
  const shared =
    before?.personne_morale_sans_siret &&
    (await databaseConnection("dossier")
      .join("porteur_de_projet", "porteur_de_projet.id", "dossier.porteur_de_projet")
      .where("porteur_de_projet.personne_morale_sans_siret", before.personne_morale_sans_siret)
      .whereNot("dossier.id", dossierId)
      .first("dossier.id"));
  if (before?.personne_morale_sans_siret && !shared) {
    await databaseConnection("personne_morale_sans_siret")
      .where({ id: before.personne_morale_sans_siret })
      .update(values);
    return before.porteur_de_projet;
  }
  const [{ id: personneMoraleSansSiretId }] = await databaseConnection("personne_morale_sans_siret")
    .insert(values)
    .returning("id");
  const [{ id }] = await databaseConnection("porteur_de_projet")
    .insert({ personne_morale_sans_siret: personneMoraleSansSiretId })
    .returning("id");
  return id;
}

/**
 * Stores the porteur de projet of each dossier (Démarche Numérique synchronization or admin).
 * A personne physique or personne morale sans SIRET belongs to its dossier and is updated in place. A porteur left
 * without dossier is deleted by the delete_orphan_porteur_de_projet trigger.
 */
export async function savePorteursDeProjet(
  porteurByDossierId: Map<DossierId, PorteurDeProjetInitializer>,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<void> {
  if (!databaseConnection.isTransaction)
    return databaseConnection.transaction((trx) => savePorteursDeProjet(porteurByDossierId, trx));
  if (porteurByDossierId.size === 0) return;

  const current: CurrentPorteur[] = await databaseConnection("dossier")
    .leftJoin("porteur_de_projet", "porteur_de_projet.id", "dossier.porteur_de_projet")
    .select(
      "dossier.id",
      "dossier.porteur_de_projet",
      "porteur_de_projet.personne_physique",
      "porteur_de_projet.personne_morale_sans_siret",
    )
    .whereIn("dossier.id", [...porteurByDossierId.keys()]);
  const currentByDossier = new Map(current.map((row) => [row.id, row]));

  // Sequential, so that two dossiers of the same SIRET share one porteur.
  for (const [dossierId, porteur] of porteurByDossierId) {
    const before = currentByDossier.get(dossierId);
    let porteurId: PorteurDeProjetId | null = null;

    if (porteur?.type === "personne_physique") {
      const { type: _type, ...personnePhysique } = porteur;
      if (before?.personne_physique) {
        await databaseConnection("personne_physique")
          .where({ id: before.personne_physique })
          .update(personnePhysique);
        porteurId = before.porteur_de_projet;
      } else {
        const [{ id: personnePhysiqueId }] = await databaseConnection("personne_physique")
          .insert(personnePhysique)
          .returning("id");
        [{ id: porteurId }] = await databaseConnection("porteur_de_projet")
          .insert({ personne_physique: personnePhysiqueId })
          .returning("id");
      }
    } else if (porteur?.type === "entreprise") {
      porteurId = await porteurDeProjetIdForSiret(porteur.siret, databaseConnection);
    } else if (porteur?.type === "personne_morale_sans_siret") {
      porteurId = await savePersonneMoraleSansSiret(porteur, before, dossierId, databaseConnection);
    }

    if (porteurId !== (before?.porteur_de_projet ?? null)) {
      await databaseConnection("dossier")
        .where({ id: dossierId })
        .update({ porteur_de_projet: porteurId });
    }
  }
}
