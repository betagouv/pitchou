import type { DossierFull, DossierSummary } from "./API_Pitchou.ts";
import type { SchemaDemarcheSimplifiee } from "./demarche-numerique/schema.ts";
import type { PitchouInstructeurCapabilities, IdentiteInstructeurPitchou } from "./capabilities.ts";
import type {
  ByClassification,
  ActiviteMenancante,
  EspeceProtegee,
  MethodeMenancante,
  MoyenDePoursuiteMenacant,
  QuantifiedImpact,
} from "./especes.d.ts";
import type Dossier from "./database/public/Dossier.ts";
import type Personne from "./database/public/Personne.ts";
import type { DossierNotification } from "./notification.ts";
import type DemarcheNumerique88444SynchronizationResult from "./database/public/DemarcheNumerique88444SynchronizationResult.ts";

export type ActivitesMethodesMoyensDePoursuiteBundle = {
  activités: ByClassification<Map<ActiviteMenancante["Identifiant Pitchou"], ActiviteMenancante>>;
  méthodes: ByClassification<Map<MethodeMenancante["Code"], MethodeMenancante>>;
  moyensDePoursuite: ByClassification<
    Map<MoyenDePoursuiteMenacant["Code"], MoyenDePoursuiteMenacant>
  >;
  identifiantPitchouVersActivitéEtImpactsQuantifiés: Map<
    string,
    ActiviteMenancante & { impactsQuantifiés: QuantifiedImpact[] }
  >;
};

export type PitchouState = {
  capabilities: Partial<PitchouInstructeurCapabilities>;
  dossierSummaries: Map<DossierSummary["id"], DossierSummary>;
  fullDossiers: Map<DossierFull["id"], DossierFull>;
  /**
   * Dossiers fetched in read-only mode. The server strips what is not shared, so
   * these are deliberately kept apart from `fullDossiers` — mixing the two would
   * leak the full dossier into read-only mode, or the stripped one out of it.
   */
  readOnlyDossiers: Map<DossierFull["id"], DossierFull>;
  followRelations?: Map<NonNullable<Personne["email"]>, Set<Dossier["id"]>>;
  notificationByDossier: Map<Dossier["id"], Omit<DossierNotification, "dossier">>;
  identité?: IdentiteInstructeurPitchou;
  /** Largest file the browser may send to object storage, in bytes (server's MAX_UPLOAD_SIZE). */
  maxUploadSizeBytes?: number;
  schemaDS88444?: SchemaDemarcheSimplifiee;
  espècesProtégéesParClassification?: ByClassification<EspeceProtegee[]>;
  espèceByCD_REF?: Map<EspeceProtegee["CD_REF"], EspeceProtegee>;
  ActivitésMéthodesMoyensDePoursuite?: ActivitesMethodesMoyensDePoursuiteBundle;
  /** Last searches typed in the dossiers search bar, most recent first */
  recentSearches?: string[];
  errors: Set<{ message: string }>;
  demarcheNumerique88444SynchronizationResults?: Pick<
    DemarcheNumerique88444SynchronizationResult,
    "success" | "timestamp"
  >[];
};
