import { makeFichierHash } from "@pitchou/server/database/fichier.ts";
import { createHash } from "node:crypto";
import type { Knex } from "knex";
import type { FileId } from "@pitchou/types/database/public/File.ts";
import type { FichierRelation } from "./downloadNewFichiers/links.ts";

export type InitialFiles = Record<number, string[]>;

// Keep only fingerprints of missing original files. Signed URLs expire and must never be saved.
export function initialFileTracker(
  pending: InitialFiles,
  selected: number[],
  existing: Set<number>,
  deleted: Set<number>,
) {
  const previous = new Map<number, Set<string>>();
  const attachments = new Map<number, Set<FileId>>();
  const species = new Map<number, FileId>();
  for (const number of deleted) delete pending[number];
  for (const number of selected) {
    if (pending[number]) previous.set(number, new Set(pending[number]));
    delete pending[number];
  }
  function record(
    number: number,
    relation: FichierRelation | undefined,
    file: {
      name: string;
      expectedSize: number;
      demarche_numerique_checksum: string | null;
      media_type: string | null;
    },
    id?: FileId,
  ) {
    if (!relation || relation === "motivation") return;
    if (existing.has(number) && !previous.has(number)) return;
    if (!existing.has(number) && id) return;
    // DN may refresh createdAt for every file when an applicant adds another attachment.
    const key = createHash("sha256")
      .update(JSON.stringify([relation, makeFichierHash(file), file.expectedSize]))
      .digest("hex");
    if (existing.has(number) && !previous.get(number)?.has(key)) return;
    if (!id) (pending[number] ??= []).push(key);
    else if (relation === "species") species.set(number, id);
    else {
      const recovered = attachments.get(number) ?? new Set<FileId>();
      recovered.add(id);
      attachments.set(number, recovered);
    }
  }
  return { record, attachments, species };
}

export const initialFilesByTransaction = new WeakMap<Knex, ReturnType<typeof initialFileTracker>>();
