import type { Knex } from "knex";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";
import { attachmentKey, type ExpectedFiles } from "./candidates.ts";

type LinkedAttachment = {
  dossier: DossierId;
  fichier: FileId;
  name: string;
  media_type: string | null;
  checksum: string | null;
  size: string;
};

export async function findAttachmentChanges(
  expected: ReadonlyMap<DossierId, ExpectedFiles>,
  received: ReadonlyMap<DossierId, FileId[]>,
  db: Knex.Transaction | Knex,
) {
  const existing: LinkedAttachment[] = await db(
    "edge_dossier__fichier_pieces_jointes_petitionnaire as a",
  )
    .select(
      "a.dossier",
      "a.fichier",
      "f.name",
      "f.media_type",
      "f.size",
      "f.demarche_numerique_checksum as checksum",
    )
    .innerJoin("file as f", "f.id", "a.fichier")
    .whereRaw("a.dossier = ANY(?::integer[])", [[...expected.keys()]]);
  const removed: LinkedAttachment[] = [];
  const candidates: LinkedAttachment[] = [];
  const receivedIds = new Map([...received].map(([id, ids]) => [id, new Set(ids)]));
  for (const edge of existing) {
    const dossier = expected.get(edge.dossier)!;
    const ids = receivedIds.get(edge.dossier);
    if (ids?.has(edge.fichier)) continue;
    if (edge.checksum === null || !dossier.keys.has(attachmentKey(edge.name, edge.checksum))) {
      // Defer genuine removals until all expected occurrences have arrived.
      if ((received.get(edge.dossier)?.length ?? 0) === dossier.count) removed.push(edge);
    } else if (ids && ids.size > 0) candidates.push(edge);
  }
  const { replaced, repairs } = await findRepairs(candidates, receivedIds, db);
  return { removed, replaced, repairs };
}

async function findRepairs(
  candidates: LinkedAttachment[],
  received: ReadonlyMap<DossierId, Set<FileId>>,
  db: Knex.Transaction | Knex,
) {
  const replaced: LinkedAttachment[] = [];
  const repairs = new Map<DossierId, Set<FileId>>();
  if (candidates.length === 0) return { replaced, repairs };

  // Only swap a link once this dossier has received a size-checked copy of the
  // same file. A successful download for another dossier cannot replace it.
  const dossiers = new Set(candidates.map(({ dossier }) => dossier));
  const files: Omit<LinkedAttachment, "dossier">[] = await db("file")
    .select(
      "id as fichier",
      "name",
      "media_type",
      "demarche_numerique_checksum as checksum",
      "size",
    )
    .whereRaw("id = ANY(?::uuid[])", [[...dossiers].flatMap((id) => [...received.get(id)!])]);
  const byId = new Map(files.map((file) => [file.fichier, file]));
  for (const edge of candidates) {
    const matches = [...received.get(edge.dossier)!].filter((id) => {
      const file = byId.get(id);
      return (
        file &&
        file.name === edge.name &&
        file.media_type === edge.media_type &&
        file.checksum === edge.checksum &&
        file.size !== edge.size
      );
    });
    if (matches.length === 0) continue;
    replaced.push(edge);
    const ids = repairs.get(edge.dossier) ?? new Set<FileId>();
    for (const id of matches) ids.add(id);
    repairs.set(edge.dossier, ids);
  }
  return { replaced, repairs };
}
