import type { DossierPhase } from "./API_Pitchou.ts";
import type { DossierId } from "./database/public/Dossier.ts";

export type DossierDemande = {
  id: DossierId;
  label: string;
  phase: DossierPhase;
};

export type DossierWorkspace = {
  demandes: DossierDemande[];
};
