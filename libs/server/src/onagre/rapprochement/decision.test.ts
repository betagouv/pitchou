import { describe, expect, it } from "vitest";
import { parseRapprochementDecision } from "./decision.ts";

const form = (entries: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
};

describe("reconciliation decision form", () => {
  it("reads a link, a no-duplicate decision and an undo", () => {
    expect(
      parseRapprochementDecision(form({ demande: "12", action: "lier", dossier: "7" })),
    ).toEqual({ demande: "12", action: "lier", dossier: 7 });
    expect(parseRapprochementDecision(form({ demande: "12", action: "pas_de_doublon" }))).toEqual({
      demande: "12",
      action: "pas_de_doublon",
    });
    expect(parseRapprochementDecision(form({ demande: "12", action: "annuler" }))).toEqual({
      demande: "12",
      action: "annuler",
    });
  });

  it.each([
    [{ action: "annuler" }, "Demande manquante"],
    [{ demande: "12", action: "fusionner" }, "Action inconnue"],
    [{ demande: "12", action: "lier" }, "Dossier invalide"],
    [{ demande: "12", action: "lier", dossier: "1.5" }, "Dossier invalide"],
    [{ demande: "12", action: "lier", dossier: "-3" }, "Dossier invalide"],
  ])("refuses %o", (entries, message) => {
    expect(() => parseRapprochementDecision(form(entries))).toThrow(message);
  });
});
