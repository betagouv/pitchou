/** Decision recorded on one Onagre demande of a project the import refused. */
export type RapprochementStatut = "a_examiner" | "liee" | "pas_de_doublon";

/** Why a Pitchou dossier looks like the Onagre project, as the import's matcher reports it. */
export type RapprochementRaison =
  | "demande_reference"
  | "project_reference"
  | "same_name_and_department"
  | "similar_name_and_department";

/** A project is decided once none of its demandes is left to review. */
export type RapprochementProjetStatut = RapprochementStatut | "decide";

export type RapprochementProjetResume = {
  onagreProjetId: string;
  nom: string;
  demandes: number;
  statut: RapprochementProjetStatut;
};

export type RapprochementDemande = {
  onagreDemandeId: string;
  reference: string | null;
  dateDepot: string | null;
  statut: RapprochementStatut;
  dossierLie: number | null;
  decidePar: string | null;
  decideLe: string | null;
};

export type RapprochementCandidat = {
  dossierId: number;
  nom: string | null;
  demarcheNumeriqueNumber: string | null;
  reference: string | null;
  departement: string | null;
  dateDepot: string | null;
  raisons: RapprochementRaison[];
  /** Empty when the match concerns every demande of the project. */
  onagreDemandeIds: string[];
};

export type RapprochementProjet = {
  onagreProjetId: string;
  nom: string;
  statut: RapprochementProjetStatut;
  demandes: RapprochementDemande[];
  candidats: RapprochementCandidat[];
};

export type RapprochementDecision =
  | { demande: string; action: "lier"; dossier: number }
  | { demande: string; action: "pas_de_doublon" | "annuler" };
