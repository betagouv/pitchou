import { findExistingFichiers, makeFichierHash } from "@pitchou/server/database/fichier.ts";
import type File from "@pitchou/types/database/public/File.ts";
import type { Knex } from "knex";
import { findLinkedFichiers, type FichierRelation } from "./links.ts";

type Candidate = Pick<File, "name" | "media_type" | "demarche_numerique_checksum"> & {
  expectedSize: number;
};

export async function findCachedFichiers(
  candidates: ReadonlyMap<number, Candidate[]>,
  transaction?: Knex.Transaction | Knex,
  relation?: FichierRelation,
) {
  const rows = await findExistingFichiers([...candidates.values()].flat(), transaction);
  const byHash = Map.groupBy(rows, makeFichierHash);
  const duplicates = [...byHash.values()].flatMap((matches) =>
    matches.length > 1 ? matches.map(({ id }) => id) : [],
  );
  const linked =
    transaction && relation && duplicates.length > 0
      ? await findLinkedFichiers(transaction, relation, [...candidates.keys()], duplicates)
      : undefined;

  return (number: number, candidate: Candidate) => {
    const matches = byHash.get(makeFichierHash(candidate));
    const expectedSize = String(candidate.expectedSize);
    const ids = linked?.get(number);
    // A different ID for the same document can create a new dossier event or decision.
    const existing = ids && matches?.find(({ id, size }) => ids.has(id) && size === expectedSize);
    if (existing) return existing.id;
    // Decision imports still use the file ID to identify an existing decision.
    if (relation === "attachment" || relation === "species")
      return matches?.findLast(({ size }) => size === expectedSize)?.id;
    return matches?.at(-1)?.id;
  };
}
