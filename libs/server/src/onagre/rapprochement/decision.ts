import type { Knex } from "knex";
import type { RapprochementDecision } from "@pitchou/types/onagreRapprochement.ts";

/** Reads the decision form of the reconciliation page; throws a French message on bad input. */
export function parseRapprochementDecision(form: FormData): RapprochementDecision {
  const demande = form.get("demande");
  const action = form.get("action");
  if (typeof demande !== "string" || demande === "") throw new TypeError("Demande manquante");
  if (action === "pas_de_doublon" || action === "annuler") return { demande, action };
  if (action !== "lier") throw new TypeError("Action inconnue");
  const dossier = Number(form.get("dossier"));
  if (!Number.isSafeInteger(dossier) || dossier <= 0) throw new TypeError("Dossier invalide");
  return { demande, action, dossier };
}

/**
 * Records the decision on a demande of the given project. A demande can only be linked to a
 * dossier proposed for its project. Nothing outside the reconciliation tables is changed.
 */
export async function decideRapprochement(
  actorId: number,
  onagreProjetId: string,
  decision: RapprochementDecision,
  trx: Knex.Transaction,
): Promise<void> {
  const demande = await trx("onagre_rapprochement_demande")
    .where({ onagre_demande_id: decision.demande, onagre_projet_id: onagreProjetId })
    .forUpdate()
    .first("onagre_demande_id");
  if (!demande) throw new TypeError("Cette demande n’appartient pas à ce projet");
  if (decision.action === "lier") {
    // A demande reference match only proposes the dossier to the demandes it was found on.
    const candidat = await trx("onagre_rapprochement_candidat")
      .where({ onagre_projet_id: onagreProjetId, dossier: decision.dossier })
      .where((query) =>
        query
          .whereRaw("raisons <> ARRAY['demande_reference']")
          .orWhereRaw("? = ANY(onagre_demande_ids)", [decision.demande]),
      )
      .first("dossier");
    if (!candidat) throw new TypeError("Ce dossier n’est pas proposé pour ce projet");
  }
  const decided = decision.action !== "annuler";
  await trx("onagre_rapprochement_demande")
    .where({ onagre_demande_id: decision.demande })
    .update({
      statut: decision.action === "lier" ? "liee" : decided ? "pas_de_doublon" : "a_examiner",
      dossier_lie: decision.action === "lier" ? decision.dossier : null,
      decide_par: decided ? actorId : null,
      decide_le: decided ? trx.fn.now() : null,
    });
}
