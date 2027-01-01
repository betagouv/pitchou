import { expect, test } from "vitest";
import { captureNativeEdits } from "./editPayload.ts";
import { createDossierCreationModel } from "./state.ts";

test("a reverted description leaves the submitted map unchanged", () => {
  const model = createDossierCreationModel();
  const geometry = { type: "Point", coordinates: [2, 48] };
  function describePoint(description: string) {
    model.projectMap = {
      type: "FeatureCollection",
      features: [{ type: "Feature", geometry, properties: { description } }],
    };
  }
  describePoint("Site");
  const changed = captureNativeEdits(model, "");
  describePoint("Site nord");
  expect(changed("")).toBe(true);
  describePoint("Site");
  expect(changed("")).toBe(false);
  model.projectMap = null;
  expect(changed("")).toBe(true);
});

test("only a submitted SIRET change makes the company choice relevant", () => {
  const model = createDossierCreationModel();
  model.demandeurType = "personne_morale";
  model.legalSiret = "12345678901234";
  const changed = captureNativeEdits(model, "");
  model.legalSiret = "98765432101234";
  expect(changed("keep")).toBe(true);
  const changedWithChoice = captureNativeEdits(model, "keep");
  expect(changedWithChoice("reset")).toBe(true);
  expect(changedWithChoice("keep")).toBe(false);
  model.legalSiret = "123 456 789 01234";
  expect(changed("keep")).toBe(false);
});
