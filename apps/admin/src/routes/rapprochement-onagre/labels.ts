import type {
  RapprochementCandidat,
  RapprochementProjetStatut,
  RapprochementRaison,
} from "@pitchou/types/onagreRapprochement.ts";

export const statutBadges: Record<RapprochementProjetStatut, { label: string; className: string }> =
  {
    a_examiner: { label: "À examiner", className: "fr-badge--warning" },
    liee: { label: "Liée", className: "fr-badge--success" },
    pas_de_doublon: { label: "Pas de doublon", className: "fr-badge--info" },
    decide: { label: "Décidé", className: "fr-badge--new" },
  };

export const raisonLabels: Record<RapprochementRaison, string> = {
  demande_reference: "Même référence de demande",
  project_reference: "Même référence de projet",
  same_name_and_department: "Même nom et département",
  similar_name_and_department: "Nom proche, même département",
};

const raisonOrder = Object.keys(raisonLabels) as RapprochementRaison[];

/**
 * The project's candidates as they apply to one demande: a demande reference match only
 * concerns the demandes it was found on, the other reasons concern the whole project.
 * Strongest reasons first.
 */
export function candidatsForDemande(
  candidats: RapprochementCandidat[],
  onagreDemandeId: string,
): RapprochementCandidat[] {
  const rank = (candidat: RapprochementCandidat) =>
    Math.min(...candidat.raisons.map((raison) => raisonOrder.indexOf(raison)));
  return candidats
    .map((candidat) => ({
      ...candidat,
      raisons: candidat.raisons
        .filter(
          (raison) =>
            raison !== "demande_reference" || candidat.onagreDemandeIds.includes(onagreDemandeId),
        )
        .toSorted((a, b) => raisonOrder.indexOf(a) - raisonOrder.indexOf(b)),
    }))
    .filter((candidat) => candidat.raisons.length > 0)
    .toSorted((a, b) => rank(a) - rank(b) || a.dossierId - b.dossierId);
}

export function formatDate(date: string | null): string {
  if (!date) return "date inconnue";
  const [year, month, day] = date.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}
