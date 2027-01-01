import { expect, test } from "vitest";
import { captureDossierFileReset, createDossierCreationModel } from "../dossierCreationModel.ts";

test("saving resets unchanged files but keeps newer selections with identical names", () => {
  const model = createDossierCreationModel();
  const file = (name: string) => new File(["test"], name);
  model.speciesFile = file("especes.ods");
  model.windFarmPlanFiles = [file("plan.pdf")];
  model.supplementalFiles = [file("carte.pdf")];
  const reset = captureDossierFileReset(model);
  const species = file("especes.ods");
  const plan = file("plan.pdf");
  model.speciesFile = species;
  model.windFarmPlanFiles = [plan];
  reset();
  expect(model.speciesFile).toBe(species);
  expect(model.windFarmPlanFiles[0]).toBe(plan);
  expect(model.supplementalFiles).toEqual([]);

  const resetNext = captureDossierFileReset(model);
  resetNext();
  expect(model.speciesFile).toBeNull();
  expect(model.windFarmPlanFiles).toEqual([]);
});

test("CV selections follow the intervenant even if rows change during the save", () => {
  const model = createDossierCreationModel();
  const person = () => ({
    nom_complet: "",
    qualification: "",
    cvFiles: [new File(["test"], "cv.pdf")],
  });
  const first = person();
  const second = person();
  model.scientifiqueIntervenants = [first, second];
  const reset = captureDossierFileReset(model);
  const added = person();
  model.scientifiqueIntervenants = [second, added];
  reset();
  expect(second.cvFiles).toEqual([]);
  expect(added.cvFiles).toHaveLength(1);
});
