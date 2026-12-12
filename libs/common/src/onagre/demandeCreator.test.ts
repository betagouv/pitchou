import { expect, test } from "vitest";
import { onagreDemandeCreatorName } from "./demandeCreator.ts";

const note = (name: string) =>
  [
    "Onagre · Créateur de la demande",
    "",
    `Nom : ${name}`,
    "Email : marie.dupont@example.org",
    "Service : DREAL Occitanie",
    "Type d’acteur : Administrateur local",
  ].join("\n");

test("only the name is read from the creator note", () => {
  expect(onagreDemandeCreatorName(note("DUPONT Marie"))).toBe("DUPONT Marie");
});

test("a deactivated Onagre account shows its bare name", () => {
  expect(onagreDemandeCreatorName(note("### DUPONT Marie - Ne pas utiliser"))).toBe("DUPONT Marie");
  expect(onagreDemandeCreatorName(note("### MARTIN-DURAND Lucie - Ne pas utiliser"))).toBe(
    "MARTIN-DURAND Lucie",
  );
});

test("a note without a name gives no creator", () => {
  expect(onagreDemandeCreatorName(undefined)).toBeNull();
  expect(onagreDemandeCreatorName("Onagre · Créateur de la demande\n\nEmail : a@b.fr")).toBeNull();
});
