import type Dossier from "../database/public/Dossier.ts";
import type { DossierSource } from "../dossierSource.ts";
import type { DossierDemarcheNumerique88444 } from "../demarche-numerique/Demarche88444.ts";
import type { DossierAccess, FrontEndDecisionAdministrative } from "./dossierDetails.ts";
import type { PorteurDeProjet, PorteurDeProjetSummary } from "../porteurDeProjet.ts";
import type { DossierActeur, DossierSummaryActeur } from "../dossierActeur.ts";
import type { ProjetMembership } from "../dossierDemandes.ts";

export type DossierPersonnesImpliquees = {
  porteur_de_projet: PorteurDeProjet | null;
  acteurs: DossierActeur[];
};

export type DossierPhase =
  | "Accompagnement amont"
  | "Étude recevabilité"
  | "Instruction"
  | "Contrôle"
  | "Classé sans suite"
  | "Obligations terminées";

export type DossierNextActionExpectedFrom =
  | "Instructeur"
  | "CNPN/CSRPN"
  | "Pétitionnaire"
  | "Consultation du public"
  | "Préfet-e"
  | "Tierce personne/administration";

type DossierLocalisation = {
  communes: { name: string; code: string; postalCode: string }[] | null | undefined;
  departments: string[] | null | undefined;
  regions: string[] | null | undefined;
  location_scope?: Dossier["location_scope"];
  primary_department?: Dossier["primary_department"];
};

export type DossierCommonData = DossierLocalisation & { source: DossierSource } & {
  projet?: (ProjetMembership & { count: number }) | null;
  main_activite: DossierDemarcheNumerique88444["Activité principale"] | null;
  /** Code of the Pitchou activity the raw label resolves to (« autre » when unmapped). */
  activite_code: string | null;
  /** Display name of that activity, decided by administrators. */
  activite_label: string | null;
};

export type GeoJSONGeometry = {
  type: string;
  coordinates?: unknown;
  geometries?: unknown;
};

export type GeoJSONFeature = {
  type: "Feature";
  geometry: GeoJSONGeometry;
  properties: Record<string, unknown> | null;
};

export type GeoJSONFeatureCollection = {
  type: "FeatureCollection";
  features: GeoJSONFeature[];
};

export type DossierSummary = Pick<
  Dossier,
  | "id"
  | "demarche_numerique_number"
  | "name"
  | "depot_date"
  | "ddep_depot_date"
  | "enjeu"
  | "linked_to_ae_regime"
  | "next_action_expected_from"
  | "next_due_date"
  | "onagre_demande_identifier"
> & { phase: DossierPhase; phase_start_date: Date | null } & DossierCommonData & {
    acteurs: DossierSummaryActeur[];
    porteur_de_projet: PorteurDeProjetSummary | null;
    access: DossierAccess;
    decisionsAdministratives: FrontEndDecisionAdministrative[] | undefined;
    avisExperts: { expert: string | null; hasSaisineFile?: boolean; hasAvisFile: boolean }[];
    especesImpacteesCD_REF: string[];
    especesImpacteesRenseignees: boolean;
    /** Content of the dossier's most recent commentaire, omitted for foreign readers. */
    latestCommentaire?: string | null;
    /** Name of the Onagre actor who created the demande, omitted for foreign readers. */
    onagreDemandeCreator?: string | null;
  };
