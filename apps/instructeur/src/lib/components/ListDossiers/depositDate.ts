import type { DossierSummary } from "@pitchou/types/API_Pitchou.ts";

/**
 * Deposit date the list sorts, groups and filters on: the DDEP deposit date for Onagre
 * dossiers, the deposit date otherwise. Mirrors DEPOSIT_DATE_SQL on the server.
 */
export function depositDate(
  dossier: Pick<DossierSummary, "source" | "depot_date" | "ddep_depot_date">,
): Date | null {
  return (dossier.source === "onagre" ? dossier.ddep_depot_date : dossier.depot_date) ?? null;
}
