import type {
  AvisExpertForTransfer,
  DossierFull,
  DossierSummary,
  DecisionAdministrativeForTransfer,
  PrescriptionWithNewControles,
  OtherAttachmentForTransfer,
  UploadUrl,
  UploadUrlRequest,
} from "./API_Pitchou.ts";
import type Dossier from "./database/public/Dossier.ts";
import type Personne from "./database/public/Personne.ts";
import type { DossierNotification, NotificationUpdate } from "./notification.ts";
import type Prescription from "./database/public/Prescription.ts";
import type Controle from "./database/public/Controle.ts";
import type DecisionAdministrative from "./database/public/DecisionAdministrative.ts";
import type AvisExpert from "./database/public/AvisExpert.ts";
import type { FileId } from "./database/public/File.ts";
import type { EvenementMetrique } from "./evenement.ts";
import type { DossierCnpnEmailSentEvent, SendCnpnEmailRequest } from "./API_Pitchou.ts";
import type { DossiersExportFormat, DossiersExportScope } from "./dossierExport.ts";

export type InstructionGroup = {
  id: string;
  name: string;
  departments: string[];
  assigned: boolean;
};

export type DossierAssignment = {
  followers: DossierFollowerCandidate[];
  groups: InstructionGroup[];
  version: string;
};

export type DossierAssignmentUpdate = {
  version: string;
  personneEmails?: string[];
  groups?: string[];
};

export type AssignmentAuthorization = {
  previous: string;
  current: string | null;
};

export type DossierFollowerCandidate = {
  email: NonNullable<Personne["email"]>;
  firstNames: Personne["first_names"];
  lastName: Personne["last_name"];
  followsDossier: boolean;
};

export type PieceJointeDeletion = {
  dossier: Dossier["id"];
  type: "saisine" | "avis" | "decision" | "autre";
  entityId: string;
  fileId: FileId;
};

/** An entry of a dossier's historique as exchanged with the API. */
export type DossierAction = {
  id: string;
  type: string;
  /** Type-specific details: field label, new value, follower email… */
  data: Record<string, unknown>;
  created_at: string | Date;
  author_email: string | null;
  author_petitionnaire: boolean;
};

/** A dossier comment as exchanged with the API. */
export type DossierCommentaire = {
  id: string;
  content: string;
  /** Dates travel as ISO strings on the wire. */
  created_at: string | Date;
  updated_at: string | Date | null;
  /** Null for the comment migrated from the former free comment (« initial »). */
  author_email: string | null;
};

export type EmailNotificationPreferences = {
  assignment: boolean;
  novelty: boolean;
  arrival: boolean;
};

export interface PitchouInstructeurCapabilities {
  getEmailNotificationPreferences: () => Promise<EmailNotificationPreferences>;
  updateEmailNotificationPreferences: (
    preferences: EmailNotificationPreferences,
  ) => Promise<EmailNotificationPreferences>;
  listerDossiers: () => Promise<DossierSummary[]>;
  exporterDossiers: (
    scope: DossiersExportScope,
    format: DossiersExportFormat,
    dossierIds?: Dossier["id"][],
    query?: string,
  ) => Promise<Blob>;
  /**
   * `readOnly` requests the restricted projection available to other services,
   * even when the caller has full access to the dossier.
   */
  recupérerDossierComplet: (
    dossierId: DossierFull["id"],
    readOnly?: boolean,
  ) => Promise<DossierFull>;
  listFollowRelations: (
    dossierId?: Dossier["id"],
  ) => Promise<{ personneEmail: Personne["email"]; followedDossierIds: Dossier["id"][] }[]>;
  updateFollowRelation: (
    direction: "suivre" | "laisser",
    personneEmail: NonNullable<Personne["email"]>,
    dossierId: Dossier["id"],
  ) => Promise<void>;
  listDossierFollowerCandidates: (dossierId: Dossier["id"]) => Promise<DossierFollowerCandidate[]>;
  getDossierAssignment: (dossierId: Dossier["id"]) => Promise<DossierAssignment>;
  updateDossierFollowers: (
    dossierId: Dossier["id"],
    update: DossierAssignmentUpdate,
  ) => Promise<AssignmentAuthorization | undefined>;
  listerEvenementsPhaseDossier: () => Promise<any[]>;
  listerActionsDossier: (dossierId: Dossier["id"]) => Promise<DossierAction[]>;
  /** Records in the historique the documents the browser just generated. */
  enregistrerDocumentsGeneres: (dossierId: Dossier["id"], documents: string[]) => Promise<void>;
  listerCommentaires: (dossierId: Dossier["id"]) => Promise<DossierCommentaire[]>;
  ajouterCommentaire: (dossierId: Dossier["id"], content: string) => Promise<DossierCommentaire>;
  modifierCommentaire: (
    dossierId: Dossier["id"],
    commentaire: Pick<DossierCommentaire, "id" | "content">,
  ) => Promise<void>;
  supprimerCommentaire: (
    dossierId: Dossier["id"],
    commentaireId: DossierCommentaire["id"],
  ) => Promise<void>;
  modifierDossier: (dossierId: Dossier["id"], dossier: Partial<DossierFull>) => Promise<void>;
  envoyerEmailCnpn: (
    dossierId: Dossier["id"],
    email: SendCnpnEmailRequest,
  ) => Promise<DossierCnpnEmailSentEvent>;
  remplirAnnotations: (annotations: any) => Promise<void>;
  modifierDecisionAdministrativeDansDossier: (
    decisionAdministrative: DecisionAdministrativeForTransfer,
  ) => Promise<void>;
  deleteDecisionAdministrative: (id: DecisionAdministrative["id"]) => Promise<unknown>;
  addOrUpdatePrescription: (
    prescription: Partial<Prescription>,
  ) => Promise<{ prescriptionId: Prescription["id"] } | number>;
  addPrescriptionsAndControles: (prescriptions: PrescriptionWithNewControles[]) => Promise<unknown>;
  deletePrescription: (id: Prescription["id"]) => Promise<unknown>;
  addOrUpdateControle: (controle: Partial<Controle>) => Promise<Controle["id"][] | number>;
  deleteControle: (id: Controle["id"]) => Promise<unknown>;
  addOrUpdateAvisExpert: (avisExpert: AvisExpertForTransfer) => Promise<string>;
  addOtherAttachment: (attachment: OtherAttachmentForTransfer) => Promise<string[]>;
  deletePieceJointe: (piece: PieceJointeDeletion) => Promise<void>;
  /** Signed URLs the browser PUTs files to, so bytes never go through the app server. */
  createUploadUrls: (request: UploadUrlRequest) => Promise<UploadUrl[]>;
  deleteAvisExpert: (id: AvisExpert["id"]) => Promise<unknown>;
  creerEvenementMetrique: (evenement: EvenementMetrique) => Promise<void>;
  /** The instructeur's last 3 distinct search-bar texts, most recent first */
  listRecentSearches: () => Promise<string[]>;
  listerNotifications: (dossierId?: Dossier["id"]) => Promise<DossierNotification[]>;
  updateNotificationForDossier: (notification: NotificationUpdate) => Promise<DossierNotification>;
}

export interface IdentiteInstructeurPitchou {
  email: string;
  estAdmin: boolean;
  /** Names of the groupes instructeurs (services) the instructeur belongs to (may be empty) */
  groupesInstructeurs: string[];
}
