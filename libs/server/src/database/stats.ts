import type { Knex } from "knex";
import { createTransaction } from "../database.ts";
import { formatISO, startOfToday } from "date-fns";
import { getBiodiversiteImpactStats, getConformiteStats } from "./stats_details.ts";

import type { PublicStats } from "@pitchou/types/API_Pitchou.ts";

/**
 * Computes Pitchou's public statistics
 */
export async function getPublicStats(): Promise<PublicStats> {
  const transaction = await createTransaction({ readOnly: true });
  const today = formatISO(startOfToday());
  try {
    const [counts] = await transaction("dossier")
      .count("* as total")
      .select(
        transaction.raw(`count(distinct (demandeur_personne_morale, demandeur_personne_physique))
         filter (where depot_date >= '2024-09-01') as petitionnaires`),
      );

    // Preserve the public metric: any recorded Contrôle phase, counted once per dossier.
    const [controle] = await transaction("evenement_phase_dossier as epd")
      .leftJoin("decision_administrative as da", (join) =>
        join.on("da.dossier", "epd.dossier").onNotNull("da.type"),
      )
      .where("epd.phase", "Contrôle")
      .countDistinct("epd.dossier as total")
      .countDistinct("da.dossier as decisions");

    const { controllablePrescriptionsP, controlesP } = getControllablePrescriptions(
      transaction,
      today,
    );

    const prescriptionWithControleCountRow = await transaction
      .from(controlesP)
      .countDistinct("prescription as count")
      .first();

    const biodiversiteImpactStats = await getBiodiversiteImpactStats(
      transaction,
      controllablePrescriptionsP,
    );

    const conformiteStats = await getConformiteStats(transaction, controlesP);
    const prescriptions = await transaction
      .from(controllablePrescriptionsP)
      .count("* as total")
      .first();
    const prescriptionWithControleCount = Number(prescriptionWithControleCountRow?.count);

    const stats: PublicStats = {
      dossierCount: Number(counts.total),
      controlePhaseDossierCount: Number(controle.total),
      controlePhaseDossierWithDecisionCount: Number(controle.decisions),
      controlePhaseDossierWithoutDecisionCount: Number(controle.total) - Number(controle.decisions),
      porteurDeProjetCountSinceSeptember2024: Number(counts.petitionnaires),
      controllablePrescriptionCount: Number(prescriptions.total),
      prescriptionWithControleCount,
      conformiteStats,
      biodiversiteImpactStats,
    };

    await transaction.commit();
    return stats;
  } catch (e) {
    await transaction.rollback();
    throw e;
  }
}

function getControllablePrescriptions(transaction: Knex.Transaction, today: string) {
  /** The prescriptions we're interested in are the controllable prescriptions, i.e. the prescriptions whose due date is in the past */
  const controllablePrescriptionsP = transaction("prescription")
    .select([
      "id",
      "avoided_surface",
      "compensated_surface",
      "avoided_nids",
      "compensated_nids",
      "avoided_individus",
      "compensated_individus",
    ])
    .where("due_date", "<=", today)
    .as("p");

  const controlesP = transaction
    .select(["controle.prescription", "controle.result", "controle.controle_date"])
    .from("controle")
    .join(controllablePrescriptionsP, "controle.prescription", "p.id")
    .as("c");

  return { controllablePrescriptionsP, controlesP };
}
