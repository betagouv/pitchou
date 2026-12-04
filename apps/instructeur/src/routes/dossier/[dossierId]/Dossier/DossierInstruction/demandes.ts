import type { DossierWorkspace } from "@pitchou/types/dossierDemandes.ts";

export async function fetchDossierWorkspace(
  dossierId: number,
  signal?: AbortSignal,
): Promise<DossierWorkspace> {
  const response = await fetch(`/dossier/${dossierId}/demandes`, { signal });
  if (!response.ok) throw new Error("Impossible de charger les demandes du dossier.");
  return response.json();
}
