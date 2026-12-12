import type { DossierWorkspace } from "@pitchou/types/projet.ts";

export async function fetchDossierWorkspace(
  dossierId: number,
  signal?: AbortSignal,
): Promise<DossierWorkspace> {
  const response = await fetch(`/dossier/${dossierId}/projet`, { signal });
  if (!response.ok) throw new Error("Impossible de charger les demandes du dossier.");
  return response.json();
}
