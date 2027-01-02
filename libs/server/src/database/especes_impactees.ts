import {
  prepareImpactEspeceFile,
  type PreparedImpactFile,
} from "./impact_espece/prepareImpactEspeceFile.ts";
import type { Knex } from "knex";

import { speciesImpactChangeField } from "@pitchou/common/especes/impactGroup.ts";

import { directDatabaseConnection } from "../database.ts";
import { logActionsDossier } from "./action_dossier.ts";
import { deleteFichiersWithoutOtherReferences } from "./fichier.ts";
import { dumpImpactEspeceFromFichier } from "./impact_espece/dumpImpactEspeceFromFichier.ts";
import { changedImpactTypes, findSpeciesRepairs } from "./impact_espece/changes.ts";

import type { default as Dossier } from "@pitchou/types/database/public/Dossier.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { DossierDS88444 } from "@pitchou/types/demarche-numerique/apiSchema.ts";
import type ImpactEspece from "@pitchou/types/database/public/ImpactEspece.ts";
import type { ActionDossierInitializer } from "@pitchou/types/database/public/ActionDossier.ts";

/**
 * Attaches the freshly downloaded espèces impactées files to their dossier and
 * records one review revision per changed impact type. Invalid spreadsheets and missing
 * previous structured data retain a coarse file revision. Storage failures defer replacements.
 */
export async function synchronizeFichiersEspecesImpacteesFromDS88444(
  especesImpacteesByDossierNumber: Map<DossierDS88444["number"], FileId | null>,
  dossierIdByDNNumber: Map<DossierDS88444["number"], Dossier["id"]>,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
  preparedFiles?: ReadonlyMap<FileId, PreparedImpactFile>,
  deferredFileCleanup?: Set<FileId>,
  recoveredInitial?: ReadonlyMap<number, FileId>,
): Promise<Set<DossierId>> {
  if (!databaseConnection.isTransaction)
    return databaseConnection.transaction((trx) =>
      synchronizeFichiersEspecesImpacteesFromDS88444(
        especesImpacteesByDossierNumber,
        dossierIdByDNNumber,
        trx,
        preparedFiles,
        deferredFileCleanup,
        recoveredInitial,
      ),
    );
  // Lock in a stable order before reading either the pointer or its impact snapshot.
  const currentRows: {
    id: DossierId;
    demarche_numerique_number: string;
    especes_impactees: FileId | null;
  }[] = await databaseConnection("dossier")
    .select(["id", "demarche_numerique_number", "especes_impactees"])
    .whereRaw("demarche_numerique_number = ANY(?::bigint[])", [
      [...especesImpacteesByDossierNumber.keys()],
    ])
    .where("source", "demarche_numerique")
    .orderBy("id")
    .forUpdate();
  const changedDossiers = new Set<DossierId>();
  const repairs = await findSpeciesRepairs(
    currentRows,
    especesImpacteesByDossierNumber,
    databaseConnection,
  );
  const cleanup = new Set<FileId>();
  for (const current of currentRows) {
    const number = Number(current.demarche_numerique_number);
    const fileId = especesImpacteesByDossierNumber.get(number);
    if (fileId === undefined || dossierIdByDNNumber.get(number) !== current.id) continue;

    const unused = await synchronizeDossierImpacts(
      current,
      fileId,
      changedDossiers,
      databaseConnection,
      repairs.has(current.id) ||
        (current.especes_impactees === null && recoveredInitial?.get(number) === fileId),
      preparedFiles,
    );
    if (unused) cleanup.add(unused);
  }

  // A caller adding other file references must finish those writes before orphan cleanup.
  if (deferredFileCleanup) {
    for (const fileId of cleanup) deferredFileCleanup.add(fileId);
  } else {
    await deleteFichiersWithoutOtherReferences([...cleanup], databaseConnection);
  }

  return changedDossiers;
}

function shouldDeferImport(
  prepared: PreparedImpactFile,
  previous: FileId | null,
  hasImpacts: boolean,
  repair: boolean,
) {
  if (prepared.unavailable === "metadata") return true;
  // Keep the first file as the submission baseline. Reading it successfully
  // later must not look like a new applicant edit.
  if (prepared.unavailable === "storage") return previous !== null || hasImpacts;
  // A repair must preserve usable rows even when the new file was read in full
  // but the spreadsheet itself is invalid or only partially parsed.
  return repair && hasImpacts && (!prepared.impactEspece || prepared.anomalies.length > 0);
}

// Check the rejected or superseded file for orphans only after all links are written.
async function synchronizeDossierImpacts(
  current: { id: DossierId; especes_impactees: FileId | null },
  fileId: FileId | null,
  changedDossiers: Set<DossierId>,
  databaseConnection: Knex.Transaction | Knex,
  repair: boolean,
  preparedFiles?: ReadonlyMap<FileId, PreparedImpactFile>,
) {
  const before: ImpactEspece[] = await databaseConnection("impact_espece").where({
    dossier: current.id,
  });
  let prepared = fileId ? (preparedFiles?.get(fileId) ?? null) : null;
  if (fileId && !preparedFiles && !before.some((row) => row.source_file === fileId))
    prepared = await prepareImpactEspeceFile(fileId, databaseConnection);
  if (
    prepared &&
    shouldDeferImport(prepared, current.especes_impactees, before.length > 0, repair)
  ) {
    console.warn("Import du fichier d’espèces reporté après une erreur de lecture.");
    return prepared.unavailable === "metadata" ? undefined : fileId;
  }
  await databaseConnection("dossier")
    .where({ id: current.id })
    .update({ especes_impactees: fileId });
  const anomalies = fileId
    ? await dumpImpactEspeceFromFichier(current.id, fileId, databaseConnection, prepared)
    : [];
  if (anomalies.length > 0) {
    console.warn("Anomalies dans un fichier d’espèces impactées", anomalies.length);
  }

  // An old file may still be shared elsewhere, so its cascade is not enough to clear rows.
  const obsolete = databaseConnection("impact_espece").where({ dossier: current.id });
  if (fileId)
    obsolete.where((rows) => rows.whereNot({ source_file: fileId }).orWhereNull("source_file"));
  await obsolete.delete();

  // Materializing an existing file is not an applicant edit, even if no rows existed yet.
  if (fileId === current.especes_impactees) return;
  if (repair) return current.especes_impactees;
  const after: ImpactEspece[] = await databaseConnection("impact_espece").where({
    dossier: current.id,
  });
  const hasPreviousSnapshot =
    current.especes_impactees === null
      ? before.length === 0
      : before.length > 0 &&
        before.every(({ source_file }) => source_file === current.especes_impactees);
  const coarse = !hasPreviousSnapshot || anomalies.length > 0;
  const groups = coarse ? [] : changedImpactTypes(before, after);
  const labels: { identifiant_pitchou: string; libelle_pitchou: string }[] =
    groups.length > 0
      ? await databaseConnection("impact_type")
          .select("identifiant_pitchou", "libelle_pitchou")
          .whereIn(
            "identifiant_pitchou",
            groups.filter((group) => group !== null),
          )
      : [];
  const labelByType = new Map(labels.map((row) => [row.identifiant_pitchou, row.libelle_pitchou]));
  const data = coarse
    ? [{ field: "especes", label: "Espèces impactées", notification: true }]
    : groups.map((group) => ({
        field: "especes",
        notification_field: speciesImpactChangeField(group),
        label: group === null ? "Type d'impact non renseigné" : (labelByType.get(group) ?? group),
        notification: true,
      }));
  const actions: ActionDossierInitializer[] = data.map((data) => ({
    dossier: current.id,
    type: "especes_renseignees",
    data,
    author_petitionnaire: true,
  }));
  await logActionsDossier(actions, databaseConnection);
  if (actions.length > 0) changedDossiers.add(current.id);
  return current.especes_impactees;
}
