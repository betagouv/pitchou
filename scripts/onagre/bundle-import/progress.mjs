import { createHash } from "node:crypto";

/**
 * The progress key of a run: the bundle SHA256, the importer version and the attachment manifest.
 * Changing the manifest or the importer version therefore imports every project again.
 */
export function progressHash(sha256, attachments) {
  const attachmentHashes = [...(attachments ?? [])]
    .map(([id, entry]) => [id, entry.sha256, entry.mediaType])
    .sort(([a], [b]) => a.localeCompare(b));
  return createHash("sha256")
    .update(JSON.stringify([sha256, "onagre-consultations-and-dn-v2", attachmentHashes]))
    .digest("hex");
}

/**
 * The projects that runs with the same progress key committed. Refuses to resume when one of them
 * lost its dossier_projet, as after a database reset that kept the onagre_import schema.
 */
export async function loadProgress(client, progressSha256) {
  // Earlier runs named the column after the bundle, though it always held the progress key.
  await client.query(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='onagre_import'
      AND table_name='import_progress' AND column_name='bundle_sha256') THEN
      ALTER TABLE onagre_import.import_progress RENAME COLUMN bundle_sha256 TO progress_sha256;
    END IF;
  END $$`);
  await client.query(`CREATE TABLE IF NOT EXISTS onagre_import.import_progress (
    progress_sha256 text NOT NULL, project_key text NOT NULL, completed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (progress_sha256, project_key)
  )`);
  await client.query(
    "COMMENT ON TABLE onagre_import.import_progress IS 'Import progress, to resume where it stopped: one row per project committed by a run.'",
  );
  await client.query(
    "COMMENT ON COLUMN onagre_import.import_progress.progress_sha256 IS 'progressSha256 of the run report: SHA256 of the bundle SHA256, the importer version and the attachment manifest, not the bundle SHA256 alone.'",
  );
  const lost = (
    await client.query(
      `SELECT p.project_key FROM onagre_import.import_progress p
       WHERE p.progress_sha256=$1 AND NOT EXISTS (
         SELECT 1 FROM onagre_import.identity i
         JOIN public.dossier_projet d ON d.id::text=i.target_id
         WHERE i.dossier_key=p.project_key AND i.source_key=p.project_key
           AND i.table_name='dossier_projet'
       ) ORDER BY p.project_key`,
      [progressSha256],
    )
  ).rows;
  if (lost.length > 0)
    throw new Error(
      `${lost.length} project(s) recorded as imported by this bundle no longer have their dossier_projet (first: ${lost[0].project_key}). The database was probably reset or restored without the onagre_import schema, and resuming would skip them: stop and investigate. On staging, the reset (STAGING_RESET_DATA) drops onagre_import with the data.`,
    );
  const rows = (
    await client.query(
      "SELECT project_key FROM onagre_import.import_progress WHERE progress_sha256=$1",
      [progressSha256],
    )
  ).rows;
  return new Set(rows.map((row) => row.project_key));
}

/** Records committed projects in the same transaction as their data. */
export async function recordProgress(client, progressSha256, projectKeys) {
  for (const projectKey of projectKeys)
    await client.query(
      "INSERT INTO onagre_import.import_progress(progress_sha256,project_key) VALUES ($1,$2) ON CONFLICT DO NOTHING",
      [progressSha256, projectKey],
    );
}
