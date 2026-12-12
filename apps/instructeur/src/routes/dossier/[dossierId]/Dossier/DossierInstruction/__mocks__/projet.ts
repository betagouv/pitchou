import type { DossierWorkspace } from "@pitchou/types/projet.ts";

/** Automatic test mock of ../projet.ts: a dossier alone in its project, without network. */
export async function fetchDossierWorkspace(): Promise<DossierWorkspace> {
  return { dossiers: [] };
}
