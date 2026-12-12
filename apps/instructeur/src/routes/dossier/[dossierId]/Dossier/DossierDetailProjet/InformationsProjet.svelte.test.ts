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
