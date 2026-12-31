import findCandidateFichiersToDownload from "@pitchou/common/findCandidateFichiersToDownload.ts";
import downloadNewFichiers, { attachmentKey } from "./downloadNewFichiers.ts";

import type { DossierDS88444, DSFile } from "@pitchou/types/demarche-numerique/apiSchema.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";
import type { ChampDescriptor } from "@pitchou/types/demarche-numerique/schema.ts";
import type { Knex } from "knex";

export async function downloadAttachments(
  dossiers: DossierDS88444[],
  fieldIds: ChampDescriptor["id"][],
  synchronizationTransactionDS: Knex.Transaction | Knex,
): Promise<Map<number, FileId[]>> {
  // Keep the field batches so later fields can reuse files stored for other dossiers.
  // Put all copies of a dossier's attachment in its first batch to try every URL together.
  const firstBatch = new Map<string, DSFile[]>();
  const batches = fieldIds.map((id) => {
    const batch = new Map<number, DSFile[]>();
    for (const [number, files] of findCandidateFichiersToDownload(dossiers, id)) {
      const current: DSFile[] = [];
      for (const file of files) {
        const key = attachmentKey(number, file);
        const target = key ? (firstBatch.get(key) ?? current) : current;
        target.push(file);
        if (key) firstBatch.set(key, target);
      }
      if (current.length > 0) batch.set(number, current);
    }
    return batch;
  });

  const attachments = new Map<number, FileId[]>();
  for (const batch of batches) {
    if (batch.size === 0) continue;
    const downloaded = await downloadNewFichiers(batch, synchronizationTransactionDS, "attachment");
    for (const [number, ids] of downloaded) {
      attachments.set(number, [...ids, ...(attachments.get(number) ?? [])]);
    }
  }
  return attachments;
}

export async function downloadNewFichiersEspecesImpactees(
  dossiers: DossierDS88444[],
  champDescriptorId: ChampDescriptor["id"],
  synchronizationTransactionDS: Knex.Transaction | Knex,
): Promise<Map<DossierDS88444["number"], FileId> | undefined> {
  const candidateFichiersEspecesImpactees: Map<DossierDS88444["number"], DSFile[]> =
    findCandidateFichiersToDownload(dossiers, champDescriptorId);

  if (candidateFichiersEspecesImpactees.size > 0) {
    // keep only the first file and ignore the others

    let candidateFichiersEspecesImpacteesOnePerChamp: Map<DossierDS88444["number"], DSFile[]> =
      new Map(
        [...candidateFichiersEspecesImpactees].map(([number, fichierDescription]) => [
          number,
          [fichierDescription[0]],
        ]),
      );

    return downloadNewFichiers(
      candidateFichiersEspecesImpacteesOnePerChamp,
      synchronizationTransactionDS,
      "species",
    ).then((newFichiers) => {
      return new Map([...newFichiers].map(([number, [id]]) => [number, id]));
    });
  }
}

export async function downloadNewFichiersMotivation(
  dossiers: DossierDS88444[],
  synchronizationTransactionDS: Knex.Transaction | Knex,
): Promise<Map<DossierDS88444["number"], FileId> | undefined> {
  const candidateFichiersMotivation: Map<DossierDS88444["number"], DSFile> = new Map(
    dossiers.filter((d) => !!d.motivationAttachment).map((d) => [d.number, d.motivationAttachment]),
  );

  //console.log('candidateFichiersMotivation', candidateFichiersMotivation.size)

  if (candidateFichiersMotivation.size > 0) {
    // keep only the first file and ignore the others
    let candidateFichiersMotivationForDownload: Map<DossierDS88444["number"], DSFile[]> = new Map(
      [...candidateFichiersMotivation].map(([number, fichierDescription]) => [
        number,
        [fichierDescription],
      ]),
    );

    return downloadNewFichiers(
      candidateFichiersMotivationForDownload,
      synchronizationTransactionDS,
      "motivation",
    ).then((newFichiers) => {
      return new Map([...newFichiers].map(([number, [id]]) => [number, id]));
    });
  }
}
