// Builds the update payload when a pitchou-native dossier is edited through the intake form.

import type {
  AdminDossierDetail,
  AdminDossierRelationsPayload,
  AdminDossierUpdatePayload,
} from "#lib/actions/adminDossiers.ts";
import { mergeDossierRelationsForEdit } from "./relations.ts";
import { buildCreationPayload } from "./payload.ts";
import type { CompanyDetailsChoice, DossierCreationModel } from "./state.ts";
import { selectedDossierAttachmentFiles } from "./fileSelections.ts";
import { showsSpeciesSection } from "./visibility.ts";
import { uploadSizeError } from "#lib/upload/uploadLimit.svelte.ts";

export function selectedSpeciesFile(model: DossierCreationModel): File | null {
  return showsSpeciesSection(model) ? model.speciesFile : null;
}

function nativeEditValues(model: DossierCreationModel) {
  const { name, depot_date, columns, relations } = buildCreationPayload(model);
  return JSON.stringify([name, depot_date, { ...columns, projet_map: undefined }, relations]);
}

// Map edits replace the collection. Editing a description keeps the original geometry.
function sameMap(a: DossierCreationModel["projectMap"], b: DossierCreationModel["projectMap"]) {
  if (a === b) return true;
  if (!a || !b || a.features.length !== b.features.length) return false;
  return a.features.every((feature, index) => {
    const other = b.features[index];
    if (feature === other) return true;
    if (feature.geometry !== other.geometry)
      return JSON.stringify(feature) === JSON.stringify(other);
    return JSON.stringify(feature.properties) === JSON.stringify(other.properties);
  });
}

export function captureNativeEdits(
  model: DossierCreationModel,
  submittedChoice: CompanyDetailsChoice,
) {
  const values = nativeEditValues(model);
  const map = model.projectMap;
  return (choice: CompanyDetailsChoice) =>
    (submittedChoice !== "" && choice !== "" && submittedChoice !== choice) ||
    values !== nativeEditValues(model) ||
    !sameMap(map, model.projectMap);
}

/**
 * Assembles the columns, relations (only when they changed) and files of the edit form.
 * Throws when a file exceeds the upload size limit.
 */
export function buildNativeEditPayload(
  model: DossierCreationModel,
  detail: AdminDossierDetail,
  companyDetailsChoice: CompanyDetailsChoice,
  initialRelations: AdminDossierRelationsPayload,
): {
  payload: AdminDossierUpdatePayload;
  relations: AdminDossierRelationsPayload;
  speciesFile: File | null;
  attachments: File[];
} {
  const intake = buildCreationPayload(model);
  const speciesFile = selectedSpeciesFile(model);
  const attachments = selectedDossierAttachmentFiles(model);
  const sizeError = uploadSizeError([...(speciesFile ? [speciesFile] : []), ...attachments]);
  if (sizeError) throw new Error(sizeError);
  const payload: AdminDossierUpdatePayload = {
    columns: {
      ...intake.columns,
      name: intake.name,
      depot_date: intake.depot_date,
    },
  };
  const relations = mergeDossierRelationsForEdit(intake.relations, detail, companyDetailsChoice);
  if (JSON.stringify(relations) !== JSON.stringify(initialRelations)) {
    payload.relations = relations;
  }
  return { payload, relations, speciesFile, attachments };
}
