import type { DossierCreationModel } from "./state.ts";
import {
  showsCompleteDossierFiles,
  showsNoDerogationArgumentFiles,
  showsOperationDetails,
  showsPreviousAssessment,
  showsScientificPurposes,
  showsSpeciesSection,
  showsWindFarmDetails,
} from "./visibility.ts";

function visibleAttachmentGroups(model: DossierCreationModel): File[][] {
  const groups: File[][] = [];
  if (showsScientificPurposes(model)) groups.push(model.purposeFiles);
  if (showsPreviousAssessment(model) && model.scientifiquePreviousAssessment === "oui") {
    groups.push(model.previousAssessmentFiles);
  }
  if (showsWindFarmDetails(model)) {
    if (model.scientifiqueMortalityMeasuresTaken === "oui")
      groups.push(model.mortalityMeasureFiles);
    groups.push(model.windFarmPlanFiles, model.eolienProtocolFiles);
  }
  if (showsOperationDetails(model)) {
    for (const person of model.scientifiqueIntervenants) groups.push(person.cvFiles);
  }
  if (showsCompleteDossierFiles(model)) groups.push(model.completeDossierFiles);
  if (showsNoDerogationArgumentFiles(model)) groups.push(model.noDerogationArgumentFiles);
  groups.push(model.supplementalFiles);
  return groups;
}

export function selectedDossierAttachmentFiles(model: DossierCreationModel): File[] {
  return visibleAttachmentGroups(model).flat();
}

const attachmentFields = [
  "purposeFiles",
  "previousAssessmentFiles",
  "mortalityMeasureFiles",
  "windFarmPlanFiles",
  "eolienProtocolFiles",
  "completeDossierFiles",
  "noDerogationArgumentFiles",
  "supplementalFiles",
] as const;

// Each picker and drop zone replaces its array. A new selection can have the same filenames.
export function captureDossierFileReset(model: DossierCreationModel) {
  const species = model.speciesFile;
  const speciesWasVisible = showsSpeciesSection(model);
  const submitted = new Set(visibleAttachmentGroups(model));
  const selections = new Set([
    ...attachmentFields.map((field) => model[field]),
    ...model.scientifiqueIntervenants.map(({ cvFiles }) => cvFiles),
  ]);
  return () => {
    // Keep an unsent spreadsheet if the field was reopened while the save was pending.
    if (model.speciesFile === species && (speciesWasVisible || !showsSpeciesSection(model))) {
      model.speciesFile = null;
    }
    // Keep selections that were hidden at submission but are now visible for the next save.
    for (const group of visibleAttachmentGroups(model)) {
      if (!submitted.has(group)) selections.delete(group);
    }
    for (const field of attachmentFields) {
      if (selections.has(model[field])) model[field] = [];
    }
    for (const person of model.scientifiqueIntervenants) {
      if (selections.has(person.cvFiles)) person.cvFiles = [];
    }
  };
}
