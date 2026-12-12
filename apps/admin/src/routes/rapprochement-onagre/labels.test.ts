import { describe, expect, it } from "vitest";
import type { RapprochementCandidat } from "@pitchou/types/onagreRapprochement.ts";
import { candidatsForDemande, formatDate } from "./labels.ts";

const candidat = (
  dossierId: number,
  raisons: RapprochementCandidat["raisons"],
  onagreDemandeIds: string[] = [],
): RapprochementCandidat => ({
  dossierId,
  nom: null,
  demarcheNumeriqueNumber: null,
  reference: null,
  departement: null,
  dateDepot: null,
  raisons,
  onagreDemandeIds,
});

describe("candidates of a demande", () => {
  const candidats = [
    candidat(3, ["similar_name_and_department"]),
    candidat(2, ["demande_reference"], ["10"]),
    candidat(1, ["similar_name_and_department", "demande_reference"], ["11"]),
  ];

  it("keeps a demande reference match on its own demande, strongest reason first", () => {
    expect(candidatsForDemande(candidats, "10").map((c) => [c.dossierId, c.raisons])).toEqual([
      [2, ["demande_reference"]],
      [1, ["similar_name_and_department"]],
      [3, ["similar_name_and_department"]],
    ]);
    expect(candidatsForDemande(candidats, "11").map((c) => c.dossierId)).toEqual([1, 3]);
  });
});

describe("dates", () => {
  it("shows a French date", () => {
    expect(formatDate("2015-03-09")).toBe("09/03/2015");
    expect(formatDate("2015-03-09T10:20")).toBe("09/03/2015");
    expect(formatDate(null)).toBe("date inconnue");
  });
});
