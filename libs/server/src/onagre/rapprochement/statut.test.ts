import { describe, expect, it } from "vitest";
import { effectiveStatut, projetStatut } from "./statut.ts";

describe("reconciliation status", () => {
  it("reviews again a link whose dossier was deleted", () => {
    expect(effectiveStatut("liee", 12)).toBe("liee");
    expect(effectiveStatut("liee", null)).toBe("a_examiner");
    expect(effectiveStatut("pas_de_doublon", null)).toBe("pas_de_doublon");
    expect(() => effectiveStatut("adoptee", null)).toThrow("Unknown reconciliation status");
  });

  it("decides a project once none of its demandes is left to review", () => {
    expect(projetStatut(["liee", "a_examiner"])).toBe("a_examiner");
    expect(projetStatut(["liee", "liee"])).toBe("liee");
    expect(projetStatut(["pas_de_doublon"])).toBe("pas_de_doublon");
    expect(projetStatut(["liee", "pas_de_doublon"])).toBe("decide");
    expect(projetStatut([])).toBe("a_examiner");
  });
});
