import type { Knex } from "knex";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { OnagreDossierNote } from "@pitchou/types/onagreDossierNote.ts";
import { directDatabaseConnection } from "../database.ts";

export async function listOnagreDossierNotes(
  dossierId: DossierId,
  db: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<OnagreDossierNote[]> {
  return db("onagre_dossier_note")
    .select(["id", "kind", "content", "created_at"])
    .where({ dossier: dossierId })
    .orderBy(["kind", "created_at", "id"]);
}
