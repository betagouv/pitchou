import type AvisExpert from "../database/public/AvisExpert.ts";
import type Controle from "../database/public/Controle.ts";
import type DecisionAdministrative from "../database/public/DecisionAdministrative.ts";
import type Dossier from "../database/public/Dossier.ts";
import type EvenementPhaseDossier from "../database/public/EvenementPhaseDossier.ts";
import type File from "../database/public/File.ts";
import type Prescription from "../database/public/Prescription.ts";
import type { DossierCnpnEmailSentEvent } from "./cnpnEmail.ts";
import type { UploadedFichier } from "./upload.ts";
import type {
  DossierCommonData,
  DossierPersonnesImpliquees,
  GeoJSONFeatureCollection,
} from "./dossierBase.ts";
import type { StatutListeRouge } from "../especes.d.ts";
import type { QuantifiedImpact } from "../especesImpact.d.ts";
import type { DossierNotification } from "../notification.ts";

/**
 * Full grants expose internal data; account permissions cap editing rights.
 */
export type DossierAccess = "complet" | "lecture_complete" | "lecture";

export type PrescriptionWithNewControles = Omit<Prescription, "id"> & {
  controles?: Omit<Controle, "id" | "prescription">[];
};

export type FrontEndPrescription = Prescription & { controles: Controle[] | undefined };

export type FrontEndFichier = Pick<File, "media_type" | "name"> & {
  id?: File["id"];
  url: string;
  size?: number | null;
  created_at?: File["created_at"] | string;
};

export type FrontEndDecisionAdministrative = Omit<DecisionAdministrative, "fichier"> & {
  fichier_url: string | undefined;
  fichier_description?: FrontEndFichier;
  hasFile?: boolean;
  prescriptions: FrontEndPrescription[] | undefined;
};

export type DecisionAdministrativeForTransfer = Partial<
  Omit<DecisionAdministrative, "fichier"> & {
    fichier_upload: UploadedFichier;
  }
>;

export type FrontEndAvisExpert = Omit<AvisExpert, "avis_fichier" | "saisine_fichier"> & {
  avis_fichier_url: string | undefined;
  saisine_fichier_url: string | undefined;
  avis_fichier_description?: FrontEndFichier;
  saisine_fichier_description?: FrontEndFichier;
};

export type OnagreConsultation = {
  key: string;
  avisExpertId: FrontEndAvisExpert["id"] | null;
  kind: "saisine" | "regulatory" | "optional";
  organisation: string | null;
  saisineDate: string | null;
  responseDate: string | null;
  outcome: string | null;
  comment: string | null;
  relatedResponseDate?: string;
  relatedSaisineDate?: string;
  relatedKey?: string;
  files: { name: string; fileId?: File["id"] }[];
};

export type FrontEndOtherAttachment = {
  id: string;
  dossier: Dossier["id"];
  fichier: File["id"];
  type: string;
  attachment_date: Date | string | null;
  created_at: Date | string;
  fichier_url: string | undefined;
  fichier_description?: FrontEndFichier;
};

export type FrontEndImpactOnEspece = {
  espece: {
    CD_REF: string;
    nomVernaculaire: string;
    nomScientifique: string;
    especeCNPN: boolean;
    especeMinisterielle: boolean;
    /** Most threatened national red-list category, null when not threatened or unknown. */
    statutListeRouge: StatutListeRouge | null;
  };
  /** null when the fichier espèce left the type d'impact empty. */
  typeImpact: {
    identifiantPitchou: string;
    libelle: string;
    criteriaAllowed: QuantifiedImpact[];
  } | null;
  methode: string | null;
  moyenDePoursuite: string | null;
  nombreIndividus: string | null;
  nids: number | null;
  oeufs: number | null;
  surfaceHabitatDetruit: number | null;
};

export type FrontEndImpactOnEspecesWithSourceFile = {
  sourceFile: (Pick<File, "media_type" | "name"> & { url: string }) | undefined;
  impacts: FrontEndImpactOnEspece[];
};

export type DossierFull = Omit<
  Dossier,
  | "communes"
  | "departments"
  | "regions"
  | "main_activite"
  | "projet_map"
  | "source"
  | "porteur_de_projet"
> &
  DossierCommonData &
  DossierPersonnesImpliquees & {
    /**
     * `lecture` has a restricted payload. `lecture_complete` exposes all internal
     * data without edits. Only `complet` permits instruction writes.
     */
    access: DossierAccess;
    /** Personal review state read in the same database snapshot as these values. Never shared. */
    notificationSnapshot?: DossierNotification;
    /** Content of the dossier's most recent commentaire. */
    latestCommentaire: string | null;
    projet_map: GeoJSONFeatureCollection | null;
    especesImpactees: FrontEndImpactOnEspecesWithSourceFile;
    // Older saved states and optimistic events do not have a database recording time yet.
    evenementsPhase: (Omit<EvenementPhaseDossier, "recorded_at"> & { recorded_at?: Date })[];
    decisionsAdministratives: FrontEndDecisionAdministrative[] | undefined;
    avisExpert: FrontEndAvisExpert[];
    onagreConsultations?: OnagreConsultation[];
    /** Name of the Onagre actor who created the demande; never sent to restricted viewers. */
    onagreDemandeCreator?: string | null;
    piecesJointesPetitionnaires: (Pick<
      File,
      "demarche_numerique_created_at" | "media_type" | "name"
    > & {
      id?: File["id"];
      url: string;
      size: number;
    })[];
    otherAttachments: FrontEndOtherAttachment[];
    cnpnEmailSentEvents?: DossierCnpnEmailSentEvent[];
  };

export type TypeDecisionAdministrative =
  | "Arrêté dérogation"
  | "Arrêté refus"
  | "Arrêté modificatif"
  | "Courrier"
  | "Autre décision";

export type ResultatControle =
  | "Conforme"
  | "Non conforme"
  | "Trop tard"
  | "En cours"
  | "Non conforme (Pas d'informations reçues)";

export type TypesActionSuiteControle =
  | "Email"
  | "Courrier"
  | "Courrier recommandé avec accusé de réception";
