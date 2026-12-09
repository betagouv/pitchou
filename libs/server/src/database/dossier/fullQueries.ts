import type { Knex } from "knex";
import { onagreDemandeCreatorName } from "@pitchou/common/onagre/demandeCreator.ts";
import type AvisExpert from "@pitchou/types/database/public/AvisExpert.ts";
import type { OnagreConsultation } from "@pitchou/types/apiPitchou/dossierDetails.ts";
import type DecisionAdministrative from "@pitchou/types/database/public/DecisionAdministrative.ts";
import type Dossier from "@pitchou/types/database/public/Dossier.ts";
import type File from "@pitchou/types/database/public/File.ts";

export type AvisWithFiles = AvisExpert & {
  avis_file_name: File["name"];
  avis_fichier_media_type: File["media_type"];
  avis_file_size: number | null;
  avis_file_created_at: File["created_at"] | null;
  saisine_file_name: File["name"];
  saisine_fichier_media_type: File["media_type"];
  saisine_file_size: number | null;
  saisine_file_created_at: File["created_at"] | null;
};
export type DecisionWithFile = DecisionAdministrative & {
  file_name: File["name"];
  file_media_type: File["media_type"];
  file_size: number | null;
};

export async function getAvisExpertDossier(
  dossierId: Dossier["id"],
  db: Knex.Transaction,
): Promise<AvisWithFiles[]> {
  return db("avis_expert")
    .select([
      "avis_expert.*",
      "file_avis.name as avis_file_name",
      "file_avis.media_type as avis_fichier_media_type",
      db.raw("file_avis.size::double precision as avis_file_size"),
      "file_avis.created_at as avis_file_created_at",
      "file_saisine.name as saisine_file_name",
      "file_saisine.media_type as saisine_fichier_media_type",
      db.raw("file_saisine.size::double precision as saisine_file_size"),
      "file_saisine.created_at as saisine_file_created_at",
    ])
    .leftJoin("file as file_avis", { "file_avis.id": "avis_expert.avis_fichier" })
    .leftJoin("file as file_saisine", { "file_saisine.id": "avis_expert.saisine_fichier" })
    .where({ dossier: dossierId });
}

export async function getDecisionsDossier(
  dossierId: Dossier["id"],
  db: Knex.Transaction,
): Promise<DecisionWithFile[]> {
  return db("decision_administrative")
    .select([
      "decision_administrative.*",
      "file_decision.name as file_name",
      "file_decision.media_type as file_media_type",
      db.raw("file_decision.size::double precision as file_size"),
    ])
    .leftJoin("file as file_decision", { "file_decision.id": "decision_administrative.fichier" })
    .where({ dossier: dossierId });
}

export async function getPiecesJointes(
  dossierId: Dossier["id"],
  db: Knex.Transaction,
): Promise<
  (Pick<File, "demarche_numerique_created_at" | "id" | "name" | "media_type"> & { size: number })[]
> {
  return db("dossier")
    .select([
      "file.id as id",
      "file.demarche_numerique_created_at as demarche_numerique_created_at",
      "file.name as name",
      "file.media_type as media_type",
      db.raw("file.size::double precision as size"),
    ])
    .leftJoin("edge_dossier__fichier_pieces_jointes_petitionnaire", {
      "edge_dossier__fichier_pieces_jointes_petitionnaire.dossier": "dossier.id",
    })
    .leftJoin("file", { "file.id": "edge_dossier__fichier_pieces_jointes_petitionnaire.fichier" })
    .where({ dossier: dossierId });
}
export async function getOnagreConsultations(
  dossierId: Dossier["id"],
  db: Knex,
): Promise<OnagreConsultation[]> {
  const rows = await db<{
    source_key: string;
    avis_expert_id: OnagreConsultation["avisExpertId"];
    payload: Omit<OnagreConsultation, "key" | "avisExpertId">;
  }>("onagre_consultation")
    .select("source_key", "avis_expert_id", "payload")
    .where("dossier", dossierId)
    .orderBy("source_key");
  return rows.map(({ source_key, avis_expert_id, payload }) => ({
    ...payload,
    key: source_key,
    avisExpertId: avis_expert_id,
  }));
}

/** Name of the Onagre actor who created the demande, from its admin note. */
export async function getOnagreDemandeCreator(
  dossierId: Dossier["id"],
  db: Knex,
): Promise<string | null> {
  const note = await db("onagre_dossier_note")
    .select("content")
    .where({ dossier: dossierId, kind: "demande_creator" })
    .orderBy("created_at")
    .orderBy("id")
    .first();
  return onagreDemandeCreatorName(note?.content);
}
