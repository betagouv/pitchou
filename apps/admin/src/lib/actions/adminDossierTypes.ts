import type { DossierSource } from "@pitchou/types/dossierSource.ts";
import type {
  PorteurDeProjet,
  PorteurDeProjetPersonneMoraleSansSiret,
} from "@pitchou/types/porteurDeProjet.ts";
import type { DossierActeur } from "@pitchou/types/dossierActeur.ts";

export type AdminDossierSummary = {
  id: number;
  name: string | null;
  demarche_numerique_number: string | null;
  source: DossierSource;
  depot_date: string | null;
  phase: string | null;
  main_activite: string | null;
  activite_code: string | null;
  activite_label: string | null;
  porteur_de_projet: PorteurDeProjet | null;
  primary_department: string | null;
  groupe_name: string | null;
};

export type DossierSortKey = "depot_date" | "name" | "phase";
export type DossierSortOrder = "asc" | "desc";

export const DOSSIER_SORT_OPTIONS: { key: DossierSortKey; label: string }[] = [
  { key: "depot_date", label: "Date de création du dossier" },
  { key: "name", label: "Nom" },
  { key: "phase", label: "Phase" },
];

export type DossiersQuery = {
  search: string;
  /** "" for every phase */
  phase: string;
  source: "" | "pitchou" | "dn" | "onagre" | "unknown";
  /** "" for every departement, WITHOUT_VALUE_FILTER for dossiers without one, otherwise a code */
  primaryDepartment: string;
  /** "" for every groupe, WITHOUT_VALUE_FILTER for dossiers without one, otherwise a groupe id */
  groupe: string;
  sort: DossierSortKey;
  order: DossierSortOrder;
  page: number;
  pageSize: number;
};

/** Filter value selecting dossiers that have no value for the filtered field. */
export const WITHOUT_VALUE_FILTER = "none";

export type DossiersFilters = Pick<
  DossiersQuery,
  "phase" | "source" | "primaryDepartment" | "groupe"
>;

export type DossiersPage = {
  dossiers: AdminDossierSummary[];
  total: number;
};

export type AdminGroupeInstructeurs = {
  id: string;
  name: string;
  demarche_number: number | null;
  active: boolean;
};

export type AdminPhaseHistoryEntry = {
  phase: string;
  timestamp: string | null;
  caused_by_email: string | null;
  demarche_numerique_agent_email: string | null;
};

export type AdminPieceJointe = {
  id: string;
  name: string;
  media_type: string | null;
  size: number | null;
  created_at: string;
  demarche_numerique_created_at: string | null;
};

export type AdminIdentiteDossierType = "demandeur" | "mandataire" | "representant";

export type AdminDossierIdentite = {
  type: AdminIdentiteDossierType;
  last_name: string | null;
  first_names: string | null;
  email: string | null;
  phone: string | null;
  role: string | null;
};

export type AdminDemandeurPersonneMorale = {
  siret: string;
  legal_name: string | null;
  address: string | null;
  postal_code: string | null;
  department: string | null;
  region: string | null;
};

type AdminDossierRelationsPayloadBase = {
  identites: AdminDossierIdentite[];
};

export type AdminDossierRelationsPayload = AdminDossierRelationsPayloadBase &
  (
    | {
        demandeur_type: "personne_physique";
        demandeur_personne_physique: {
          last_name: string;
          first_names: string;
          email: string | null;
          address: string | null;
          phone: string | null;
          role: string | null;
        };
        demandeur_personne_morale: null;
        demandeur_personne_morale_sans_siret?: null;
      }
    | {
        demandeur_type: "personne_morale";
        demandeur_personne_physique: null;
        demandeur_personne_morale: AdminDemandeurPersonneMorale;
        demandeur_personne_morale_sans_siret?: null;
      }
    | {
        demandeur_type: "personne_morale_sans_siret";
        demandeur_personne_physique: null;
        demandeur_personne_morale: null;
        demandeur_personne_morale_sans_siret: Omit<PorteurDeProjetPersonneMoraleSansSiret, "type">;
      }
  );

export type AdminDossierDetail = {
  dossier: Record<string, unknown> & {
    id: number;
    name: string | null;
    demarche_numerique_number: string | null;
    demarche_number: number | null;
    depot_date: string | null;
  };
  source: DossierSource;
  managedByDn: boolean;
  phase: string;
  porteur_de_projet: PorteurDeProjet | null;
  groupes: { id: string; name: string }[];
  acteurs: DossierActeur[];
  evenementsPhase: AdminPhaseHistoryEntry[];
  piecesJointes: AdminPieceJointe[];
  especesImpactees: { id: string; name: string; media_type: string | null } | null;
};

export type AdminDossierCreationPayload = {
  name: string;
  depot_date: string | null;
  phase: string | null;
  relations: AdminDossierRelationsPayload;
  columns?: Record<string, unknown>;
};

export type AdminDossierMinimalCreationPayload = {
  name: string;
  primary_department: string;
  porteur_de_projet:
    | { type: "personne_physique"; last_name: string; first_names: string }
    | { type: "entreprise"; siret: string }
    | PorteurDeProjetPersonneMoraleSansSiret;
};

export type AdminDossierUpdatePayload = {
  columns?: Record<string, unknown>;
  evenementsPhase?: { phase: string; timestamp: string }[];
  relations?: AdminDossierRelationsPayload;
};
