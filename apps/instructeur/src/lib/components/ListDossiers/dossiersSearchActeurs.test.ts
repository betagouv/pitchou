import { expect, test } from "vitest";

import type { DossierSummaryActeur, Involvement } from "@pitchou/types/dossierActeur.ts";
import { searchableText } from "./listModel.ts";
import { makeDossier, makeContext } from "./testHelpers.ts";

function acteur(
  involvements: Involvement[],
  last_name: string,
  first_names: string,
): DossierSummaryActeur {
  return { involvements, last_name, first_names };
}

test("the dossiers list search matches the déposants, mandataires and bénéficiaires", () => {
  const text = searchableText(
    makeDossier({
      acteurs: [
        acteur(["mandataire", "deposant"], "Rousseau", "Jean-Baptiste"),
        acteur(["beneficiaire"], "Martin", "Louise"),
        acteur(["beneficiaire_demarche_numerique"], "Durand", "Élise"),
        acteur(["personne_contact"], "Leroy", "Anne"),
      ],
    }),
    makeContext(),
  );
  expect(text).toContain("rousseau");
  expect(text).toContain("jean-baptiste");
  expect(text).toContain("martin");
  for (const other of ["durand", "elise", "leroy"]) expect(text).not.toContain(other);
});
