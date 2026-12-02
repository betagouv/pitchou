import type { DossierActeur, Involvement } from "@pitchou/types/dossierActeur.ts";

/** Involvements kept in the dossiers list and searched: déposants, mandataires and bénéficiaires. */
export const summaryInvolvements: Involvement[] = ["deposant", "mandataire", "beneficiaire"];

/** Involvements whose contact details the dossiers list keeps; the others only keep names. */
const contactInvolvements: Involvement[] = ["deposant", "mandataire"];

/** The acteurs of the dossiers list: only their summary involvements. */
export function summaryActeurs(acteurs: DossierActeur[]): DossierActeur[] {
  return acteurs.flatMap((acteur) => {
    const involvements = acteur.involvements.filter((involvement) =>
      summaryInvolvements.includes(involvement),
    );
    if (involvements.length === 0) return [];
    if (involvements.some((involvement) => contactInvolvements.includes(involvement))) {
      return [{ ...acteur, involvements }];
    }
    const { first_names, last_name } = acteur;
    return [
      { involvements, first_names, last_name, email: null, address: null, phone: null, role: null },
    ];
  });
}
