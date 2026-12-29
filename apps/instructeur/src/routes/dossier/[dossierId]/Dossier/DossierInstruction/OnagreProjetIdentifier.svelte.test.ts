import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/svelte";

import DossierInstruction from "../DossierInstruction.svelte";
import { fakeDossierFull } from "../../../../fakeDossier.ts";

import type { DossierFull } from "@pitchou/types/API_Pitchou.ts";

vi.mock(import("./projet.ts"));

const renderDossier = (fields: Partial<DossierFull>) =>
  render(DossierInstruction, {
    dossier: fakeDossierFull(fields),
    email: "instructeur@example.com",
  });

afterEach(cleanup);

test("le numéro de projet Onagre s'affiche sous le numéro de demande", () => {
  renderDossier({ source: "onagre", onagre_projet_identifier: "2014-08-17-00009" });

  const projet = screen.getByText("2014-08-17-00009");
  expect(screen.getByText("N° de projet Onagre")).toBeTruthy();
  expect(
    screen.getByLabelText("N° de demande Onagre").compareDocumentPosition(projet) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test.each([
  { source: "onagre" as const, onagre_projet_identifier: null },
  { source: "pitchou" as const, onagre_projet_identifier: "2014-08-17-00009" },
])("le numéro est masqué pour $source avec $onagre_projet_identifier", (fields) => {
  renderDossier(fields);
  expect(screen.queryByText("N° de projet Onagre")).toBeNull();
});
