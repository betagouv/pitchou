import type {
  DossierActeur,
  DossierSummaryActeur,
  Involvement,
} from "@pitchou/types/dossierActeur.ts";

/** Involvements kept in the dossiers list and searched: déposants, mandataires and bénéficiaires. */
export const summaryInvolvements: Involvement[] = ["deposant", "mandataire", "beneficiaire"];

export function summaryActeurs(acteurs: DossierActeur[]): DossierSummaryActeur[] {
  return acteurs.flatMap(({ first_names, last_name, involvements: allInvolvements }) => {
    const involvements = allInvolvements.filter((involvement) =>
      summaryInvolvements.includes(involvement),
    );
    return involvements.length > 0 ? [{ first_names, last_name, involvements }] : [];
  });
}
