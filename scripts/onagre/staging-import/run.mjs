import { createHash } from "node:crypto";
import { initialize } from "../local-import/connection.mjs";
import { batches } from "./batches.mjs";
import { restoreReferences } from "./references.mjs";
import { getReviewer } from "../local-import/routing.mjs";

export async function run({
  client,
  objects,
  bundle,
  sha256,
  reviewerEmail,
  apply,
  limit,
  attachments,
}) {
  const progressSha256 = progressHash(sha256, attachments);
  const report = {
    mode: apply ? "apply" : "dry-run",
    bundleSha256: sha256,
    progressSha256,
    reviewedThrough: bundle.reviewedThrough,
    reviewerGrant: reviewerEmail !== undefined,
    startedAt: new Date().toISOString(),
    projects: 0,
    demandes: 0,
    resumed: 0,
    created: 0,
    updated: 0,
    enrichment: [],
    preservedEdits: 0,
    failures: [],
    batches: 0,
  };
  await client.begin();
  await initialize(client, "staging");
  if (reviewerEmail !== undefined) await getReviewer(client, reviewerEmail);
  report.references = await restoreReferences(client, bundle.references);
  const done = await loadProgress(client, progressSha256);
  if (apply) await client.finish(true);
  let seen = 0;
  const queue = [];
  const flush = batches({
    client,
    objects,
    sha256,
    progressSha256,
    reviewerEmail,
    apply,
    report,
    attachments,
  });
  try {
    for await (const entry of bundle.projects()) {
      if (limit && seen++ >= limit) break;
      if (apply && done.has(entry.project.identity.key)) {
        report.resumed++;
        continue;
      }
      queue.push(entry);
      if (queue.length === 20) await flush(queue.splice(0));
    }
    await flush(queue.splice(0));
    await client.finish(false);
    report.finishedAt = new Date().toISOString();
    await objects.report(sha256, report);
    console.log(JSON.stringify(report));
    if (report.failures.length > 0)
      throw new Error(
        `${report.failures.length} projects require reconciliation; see retained staging report`,
      );
  } catch (error) {
    await client.finish(false);
    report.error = error.message;
    await objects.report(sha256, report);
    throw error;
  }
}

function progressHash(sha256, attachments) {
  const attachmentHashes = [...(attachments ?? [])]
    .map(([id, entry]) => [id, entry.sha256, entry.mediaType])
    .sort(([a], [b]) => a.localeCompare(b));
  return createHash("sha256")
    .update(JSON.stringify([sha256, "onagre-consultations-and-dn-v2", attachmentHashes]))
    .digest("hex");
}

async function loadProgress(client, progressSha256) {
  await client.query(`CREATE TABLE IF NOT EXISTS onagre_import.import_progress (
    bundle_sha256 text NOT NULL, project_key text NOT NULL, completed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (bundle_sha256, project_key)
  )`);
  await client.query(
    "COMMENT ON TABLE onagre_import.import_progress IS 'Import progress, to resume where it stopped.'",
  );
  const rows = (
    await client.query(
      "SELECT project_key FROM onagre_import.import_progress WHERE bundle_sha256=$1",
      [progressSha256],
    )
  ).rows;
  return new Set(rows.map((row) => row.project_key));
}
