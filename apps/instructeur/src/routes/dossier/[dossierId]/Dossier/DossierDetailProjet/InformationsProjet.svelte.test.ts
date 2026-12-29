import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/svelte";
import InformationsProjet from "./InformationsProjet.svelte";
import type { DossierFull } from "@pitchou/types/API_Pitchou.ts";

vi.mock("../readOnly.ts", () => ({ readOnlyMode: () => ({ current: false }) }));
vi.mock("$app/env/public", () => ({ PUBLIC_PITCHOU_ENV: "" }));

const dossier = (fields: Partial<DossierFull>) =>
  ({ id: 123, name: "Projet", source: "onagre", ...fields }) as unknown as DossierFull;

afterEach(cleanup);

test("an Onagre dossier names the creator of its demande", () => {
  const view = render(InformationsProjet, {
    dossier: dossier({ onagreDemandeCreator: "DUPONT Marie" }),
  });
  expect(view.getByText("Créateur de la demande dans Onagre", { exact: false })).toBeTruthy();
  expect(view.getByText("DUPONT Marie")).toBeTruthy();
});

test("a dossier without a known creator does not show the field", () => {
  const view = render(InformationsProjet, { dossier: dossier({ onagreDemandeCreator: null }) });
  expect(view.queryByText("Créateur de la demande dans Onagre", { exact: false })).toBeNull();
});

test("an Onagre dossier shows the code of its projet", () => {
  const view = render(InformationsProjet, {
    dossier: dossier({ onagre_projet_identifier: "2016-10-11x-00942" }),
  });
  expect(view.getByText("Code projet Onagre", { exact: false })).toBeTruthy();
  expect(view.getByText("2016-10-11x-00942")).toBeTruthy();
});

test.each([
  { source: "onagre" as const, onagre_projet_identifier: null },
  { source: "pitchou" as const, onagre_projet_identifier: "2016-10-11x-00942" },
])("the projet code is hidden for $source with $onagre_projet_identifier", (fields) => {
  const view = render(InformationsProjet, { dossier: dossier(fields) });
  expect(view.queryByText("Code projet Onagre", { exact: false })).toBeNull();
});
