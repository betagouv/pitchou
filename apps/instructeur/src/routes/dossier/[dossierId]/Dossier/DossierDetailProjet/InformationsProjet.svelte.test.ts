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

test("the service coordinateur DAU is shown right below the AE regime", () => {
  const view = render(InformationsProjet, {
    dossier: dossier({
      linked_to_ae_regime: true,
      service_coordinateur_dau: "DREAL Occitanie",
      ae_procedures: "Procédure",
    }),
  });
  const rows = [...view.container.querySelectorAll(".project-field")].map((row) =>
    row.textContent?.replaceAll(/\s+/gu, " ").trim(),
  );
  const regimeIndex = rows.indexOf("Rattachement au régime AE : Oui");
  expect(regimeIndex).toBeGreaterThan(-1);
  expect(rows[regimeIndex + 1]).toBe("Service coordinateur DAU : DREAL Occitanie");
});

test("the service coordinateur DAU is shown even when the AE regime is unknown", () => {
  const view = render(InformationsProjet, {
    dossier: dossier({ linked_to_ae_regime: null, service_coordinateur_dau: "DREAL Occitanie" }),
  });
  expect(view.getByText("DREAL Occitanie")).toBeTruthy();
});

test("a dossier without a service coordinateur DAU does not show the field", () => {
  const view = render(InformationsProjet, { dossier: dossier({ service_coordinateur_dau: null }) });
  expect(view.queryByText("Service coordinateur DAU", { exact: false })).toBeNull();
});
