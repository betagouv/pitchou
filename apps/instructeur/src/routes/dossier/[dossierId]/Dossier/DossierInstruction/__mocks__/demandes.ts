import type { DossierWorkspace } from "@pitchou/types/dossierDemandes.ts";

/** Automatic test mock of ../demandes.ts: a dossier alone in its project, without network. */
export async function fetchDossierWorkspace(): Promise<DossierWorkspace> {
  return { projet: null, access: "complet", demandes: [] };
}
