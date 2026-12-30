import type { FileId } from "@pitchou/types/database/public/File.ts";
import type { Knex } from "knex";

export type FichierRelation = "attachment" | "motivation" | "species";

export async function findLinkedFichiers(
  transaction: Knex.Transaction | Knex,
  relation: FichierRelation,
  numbers: number[],
  fileIds: FileId[],
) {
  const dossiers = transaction("dossier as d")
    .where("d.source", "demarche_numerique")
    .whereRaw("d.demarche_numerique_number = ANY(?::bigint[])", [numbers]);
  const rows: { demarche_numerique_number: string; fichier: FileId }[] =
    relation === "species"
      ? await dossiers
          .whereRaw("d.especes_impactees = ANY(?::uuid[])", [fileIds])
          .select("d.demarche_numerique_number", "d.especes_impactees as fichier")
      : await dossiers
          .join(
            relation === "attachment"
              ? "edge_dossier__fichier_pieces_jointes_petitionnaire as r"
              : "decision_administrative as r",
            "r.dossier",
            "d.id",
          )
          .whereRaw("r.fichier = ANY(?::uuid[])", [fileIds])
          .select("d.demarche_numerique_number", "r.fichier");
  const linked = new Map<number, Set<FileId>>();
  for (const { demarche_numerique_number, fichier } of rows) {
    const number = Number(demarche_numerique_number);
    const ids = linked.get(number) ?? new Set<FileId>();
    ids.add(fichier);
    linked.set(number, ids);
  }
  return linked;
}
