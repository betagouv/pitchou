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
