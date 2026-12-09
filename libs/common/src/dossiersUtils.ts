import type { DossierFull, DossierPhase, DossierSummary } from "@pitchou/types/API_Pitchou.ts";
import { summaryActeurs } from "./dossierActeur.ts";
import { summaryPorteurDeProjet } from "./porteurDeProjet.ts";

export function DossierFullToDossierSummary(dossierFull: DossierFull): DossierSummary {
  const {
    // Properties copied directly
    id,
    access,
    demarche_numerique_number,
    source,
    name,
    projet,
    main_activite,
    activite_code,
    activite_label,
    enjeu,
    latestCommentaire,
    onagreDemandeCreator,
    linked_to_ae_regime,
    onagre_demande_identifier,
    depot_date,
    ddep_depot_date,
    decisionsAdministratives,

    // Localisation (already in the right format)
    communes,
    departments,
    regions,

    // People involved
    porteur_de_projet,
    acteurs,

    // Next action
    next_action_expected_from,
    next_due_date,

    // Avis d'expert (for the presence of the files)
    avisExpert,

    // impacts on especes, for presence
    especesImpactees,

    // Events used to extract the phase
    evenementsPhase,
  } = dossierFull;

  // Find the most recent phase
  // PPP to fix
  const currentPhase: DossierPhase = evenementsPhase[0]?.phase ?? "Accompagnement amont";
  const currentPhaseStartDate = evenementsPhase[0] ? evenementsPhase[0].timestamp : depot_date;

  const dossierSummary: DossierSummary = {
    // Simple properties
    id,
    access,
    demarche_numerique_number,
    source,
    name,
    projet,
    main_activite,
    activite_code,
    activite_label,
    enjeu,
    latestCommentaire,
    onagreDemandeCreator,
    linked_to_ae_regime,
    onagre_demande_identifier,
    decisionsAdministratives: decisionsAdministratives?.map((decision) => ({
      ...decision,
      hasFile: decision.fichier_url !== undefined,
    })),
    avisExperts: avisExpert.map((ae) => ({
      expert: ae.expert,
      hasSaisineFile: ae.saisine_fichier_url !== undefined,
      hasAvisFile: ae.avis_fichier_url !== undefined,
    })),
    especesImpacteesCD_REF: [
      ...new Set(especesImpactees.impacts.map(({ espece }) => espece.CD_REF)),
    ],
    especesImpacteesRenseignees: especesImpactees.impacts.length > 0,

    // Statistics
    depot_date,
    ddep_depot_date,

    // Localisation
    communes,
    departments,
    regions,

    // People involved
    porteur_de_projet: summaryPorteurDeProjet(porteur_de_projet),
    acteurs: summaryActeurs(acteurs),

    // Phase and next action
    phase: currentPhase,
    phase_start_date: currentPhaseStartDate,
    next_action_expected_from,
    next_due_date,
  };

  Object.freeze(dossierSummary);

  return dossierSummary;
}
