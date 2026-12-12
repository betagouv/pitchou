import type {
  RapprochementProjetStatut,
  RapprochementStatut,
} from "@pitchou/types/onagreRapprochement.ts";

const statuts = new Set<string>(["a_examiner", "liee", "pas_de_doublon"]);

/** A link whose dossier was deleted no longer decides anything: the demande is reviewed again. */
export function effectiveStatut(statut: string, dossierLie: number | null): RapprochementStatut {
  if (!statuts.has(statut)) throw new Error(`Unknown reconciliation status: ${statut}`);
  return statut === "liee" && dossierLie === null ? "a_examiner" : (statut as RapprochementStatut);
}

export function projetStatut(demandes: RapprochementStatut[]): RapprochementProjetStatut {
  if (demandes.length === 0 || demandes.includes("a_examiner")) return "a_examiner";
  if (demandes.every((statut) => statut === "liee")) return "liee";
  if (demandes.every((statut) => statut === "pas_de_doublon")) return "pas_de_doublon";
  return "decide";
}
