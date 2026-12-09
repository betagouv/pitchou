import type { DossierAccess, DossierPhase } from "./API_Pitchou.ts";
import type { DossierId } from "./database/public/Dossier.ts";

export type ProjetMembership = { id: string; name: string; demandeLabel: string };

export type DossierDemande = {
  id: DossierId;
  label: string;
  phase: DossierPhase;
};

export type DossierWorkspace = {
  projet: { id: string; name: string } | null;
  access: DossierAccess;
  demandes: DossierDemande[];
};
