import type { Knex } from "knex";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";
import { logActionsDossier } from "../action_dossier.ts";
import { insertBatches } from "../insertBatches.ts";

type FileEdge = { dossier: DossierId; fichier: FileId };

export async function deleteFileEdges(edges: FileEdge[], db: Knex.Transaction | Knex) {
  if (edges.length === 0) return;
  await db("edge_dossier__fichier_pieces_jointes_petitionnaire")
    .delete()
    .whereRaw(`(dossier, fichier) IN (SELECT * FROM unnest(?::integer[], ?::uuid[]))`, [
      edges.map(({ dossier }) => dossier),
      edges.map(({ fichier }) => fichier),
    ]);
}

export async function insertFileEdges(
  edges: FileEdge[],
  dossiersWithNewPiecesJointes: Set<DossierId>,
  databaseConnection: Knex.Transaction | Knex,
  repairs: ReadonlyMap<DossierId, ReadonlySet<FileId>>,
) {
  for (const batch of insertBatches(edges)) {
    // Several DN fields or overlapping syncs can submit the same link.
    // Only the insert that creates it should record an import in the history.
    const inserted: typeof edges = await databaseConnection(
      "edge_dossier__fichier_pieces_jointes_petitionnaire",
    )
      .insert(batch)
      .onConflict(["dossier", "fichier"])
      .ignore()
      .returning(["dossier", "fichier"]);

    // Restoring the same attachment is not a new submission by the petitioner.
    const newEdges = inserted.filter(({ dossier, fichier }) => !repairs.get(dossier)?.has(fichier));
    if (newEdges.length > 0) {
      const fileNames = new Map<FileId, string | null>(
        (
          await databaseConnection("file")
            .select(["id", "name"])
            .whereIn(
              "id",
              newEdges.map(({ fichier }) => fichier),
            )
        ).map(({ id, name }: { id: FileId; name: string | null }) => [id, name]),
      );
      await logActionsDossier(
        newEdges.map(({ dossier, fichier }) => ({
          dossier,
          type: "piece_jointe_importee",
          data: {
            name: fileNames.get(fichier) ?? null,
            field: fileNames.get(fichier) ?? "Pièce jointe",
            notification_field: `piece:${fichier}`,
            label: fileNames.get(fichier) ?? "Pièce jointe",
            notification: true,
          },
          author_petitionnaire: true,
        })),
        databaseConnection,
      );
      for (const { dossier } of newEdges) dossiersWithNewPiecesJointes.add(dossier);
    }
  }
}

export async function logRemovedFiles(
  edgesToDelete: { dossier: DossierId; fichier: FileId; name: string | null }[],
  databaseConnection: Knex.Transaction | Knex,
) {
  await logActionsDossier(
    edgesToDelete.map(({ dossier, fichier, name }) => ({
      dossier,
      type: "champ_modifie",
      author_petitionnaire: true,
      data: {
        field: name ?? "Pièce jointe",
        notification_field: `piece:${fichier}`,
        label: name ?? "Pièce jointe supprimée",
        from: name,
        to: null,
        notification: true,
      },
    })),
    databaseConnection,
  );
}
