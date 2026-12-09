import { rawText } from "./actors/source.mjs";

// Prepared comments kept for administrators only (owner decision, 2026-12-02): they are written
// to onagre_dossier_note instead of the instructors' comment thread.
const noteKinds = [[":species-review", "species_precision"]];

/**
 * The Onagre actor who created the demande (owner decision, 2026-12-03), written as an admin note:
 * `demandes.acteursid` → `acteurs`, its service and its actor type. Instructors see only the name,
 * in the project details (owner decision, 2026-12-09). Initial demandes, prepared from `projet`,
 * have no creator and get no note.
 */
export function creatorRecords(sample) {
  if (sample.identity.sourceTable !== "demandes") return [];
  const rows = sample.source?.rows ?? {};
  const demande = rows.demandes?.find((row) => row.demandesid === sample.identity.sourceId);
  const acteur = rows.acteurs?.find((row) => demande && row.acteursid === demande.acteursid);
  if (!acteur) return [];
  const mail = rawText(acteur.mail);
  const contact = rawText(acteur.mailcontact);
  const interim = rawText(acteur.mailcontactinterim);
  const shown = new Set([mail?.toLowerCase()]);
  const distinct = (value) => {
    if (!value || shown.has(value.toLowerCase())) return null;
    shown.add(value.toLowerCase());
    return value;
  };
  const lines = [
    ["Nom", rawText(acteur.nom)],
    ["Email", mail],
    ["Email de contact", distinct(contact)],
    ["Email de contact intérim", distinct(interim)],
    [
      "Service",
      rawText(rows.services?.find((row) => row.servicesid === acteur.servicesid)?.nomservice),
    ],
    [
      "Type d’acteur",
      rawText(
        rows.typesacteur?.find((row) => row.typesacteurid === acteur.typesacteurid)?.libtypesacteur,
      ),
    ],
  ].filter(([, value]) => value);
  if (lines.length === 0) return [];
  // libs/common/src/onagre/demandeCreator.ts reads the `Nom : …` line back for instructors.
  const content = [
    "Onagre · Créateur de la demande",
    "",
    ...lines.map(([label, value]) => `${label} : ${value}`),
  ].join("\n");
  const noteKey = `${sample.identity.key}:creator`;
  return [
    {
      table: "onagre_dossier_note",
      sourceKey: noteKey,
      values: { kind: "demande_creator", source_key: noteKey, content },
    },
  ];
}

/** The table and values the importer writes for a prepared related record. */
export function relatedRecordTarget(record) {
  if (record.table !== "commentaire") return { table: record.table, values: record.values };
  const kind = noteKinds.find(([suffix]) => record.sourceKey.endsWith(suffix))?.[1];
  if (!kind) return { table: record.table, values: record.values };
  return {
    table: "onagre_dossier_note",
    values: { kind, source_key: record.sourceKey, content: record.values.content },
  };
}

/**
 * Moves a note previously imported as an instructor comment, keeping its creation date.
 * An edited comment stops the move for reconciliation. Returns whether a move happened.
 */
export async function moveImportedComment(client, dossierKey, record) {
  const target = relatedRecordTarget(record);
  if (target.table !== "onagre_dossier_note") return false;
  const identity = (
    await client.query(
      "SELECT * FROM onagre_local_import.identity WHERE dossier_key=$1 AND source_key=$2 FOR UPDATE",
      [dossierKey, record.sourceKey],
    )
  ).rows[0];
  if (identity?.table_name !== "commentaire") return false;
  const comment = (
    await client.query("SELECT * FROM commentaire WHERE id=$1 FOR UPDATE", [identity.target_id])
  ).rows[0];
  if (!comment)
    throw new Error(`Imported record was deleted: ${record.sourceKey}. Restore it before moving.`);
  if (
    comment.content !== identity.last_fields.content ||
    comment.personne !== null ||
    comment.updated_at !== null
  )
    throw new Error(`Conflict for ${record.sourceKey}: the imported comment was edited.`);
  const values = { ...target.values, content: comment.content };
  const note = (
    await client.query(
      `INSERT INTO onagre_dossier_note (dossier, kind, source_key, content, created_at)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [comment.dossier, values.kind, values.source_key, values.content, comment.created_at],
    )
  ).rows[0];
  await client.query("DELETE FROM commentaire WHERE id=$1", [comment.id]);
  await client.query(
    `UPDATE onagre_local_import.identity SET table_name='onagre_dossier_note', target_id=$3, last_fields=$4
     WHERE dossier_key=$1 AND source_key=$2`,
    [dossierKey, record.sourceKey, note.id, JSON.stringify(values)],
  );
  return true;
}
