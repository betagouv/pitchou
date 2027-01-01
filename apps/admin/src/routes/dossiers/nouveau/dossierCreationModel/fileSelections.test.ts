import { EOLIEN_SUIVI_MORTALITE_ACTIVITE_CODE } from "@pitchou/common/activiteCodes.ts";
import { dossierRequestContextOptions } from "@pitchou/common/dossierFormOptions.ts";
import { expect, test } from "vitest";
import {
  captureDossierFileReset,
  createDossierCreationModel,
  selectedDossierAttachmentFiles,
  selectedSpeciesFile,
} from "../dossierCreationModel.ts";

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

test("a spreadsheet revealed during a save stays pending until it is submitted", () => {
  const model = createDossierCreationModel();
  const file = new File(["test"], "especes.ods");
  model.speciesFile = file;
  model.requestContext = dossierRequestContextOptions[0];
  expect(selectedSpeciesFile(model)).toBeNull();
  const reset = captureDossierFileReset(model);
  model.requestContext = dossierRequestContextOptions[2];
  reset();
  expect(selectedSpeciesFile(model)).toBe(file);

  const resetAfterUpload = captureDossierFileReset(model);
  model.requestContext = dossierRequestContextOptions[0];
  resetAfterUpload();
  expect(model.speciesFile).toBeNull();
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

test("reopened plans and CVs stay pending even when the same file was submitted elsewhere", () => {
  const model = createDossierCreationModel();
  const plan = new File(["plan"], "plan.pdf");
  const cv = new File(["cv"], "cv.pdf");
  model.windFarmPlanFiles = [plan];
  model.scientifiqueIntervenants[0].cvFiles = [cv];
  model.supplementalFiles = [plan];
  expect(selectedDossierAttachmentFiles(model)).toEqual([plan]);

  const reset = captureDossierFileReset(model);
  model.activiteCode = EOLIEN_SUIVI_MORTALITE_ACTIVITE_CODE;
  reset();
  expect(model.supplementalFiles).toEqual([]);
  expect(selectedDossierAttachmentFiles(model)).toEqual([plan, cv]);

  const resetAfterUpload = captureDossierFileReset(model);
  model.activiteCode = "";
  resetAfterUpload();
  expect(model.windFarmPlanFiles).toEqual([]);
  expect(model.scientifiqueIntervenants[0].cvFiles).toEqual([]);
});
