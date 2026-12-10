import { initialize } from "../local-import/connection.mjs";
import { getReviewer } from "../local-import/routing.mjs";
import { batches } from "./batches.mjs";
import { restoreReferences } from "./references.mjs";
import { loadProgress, progressHash } from "./progress.mjs";
import { createReport, reportKey } from "./report.mjs";

const batchSize = 20;

export async function run({
  client,
  objects,
  bundle,
  sha256,
  reviewerEmail,
  apply,
  limit,
  attachments,
  environment,
  log = console.log,
}) {
  if (!["staging", "production"].includes(environment))
    throw new Error(`Unsupported bundle environment: ${environment}`);
  const progressSha256 = progressHash(sha256, attachments);
  const report = createReport({
    apply,
    environment,
    sha256,
    progressSha256,
    bundle,
    reviewerEmail,
  });
  try {
    const done = await prepare(client, { environment, reviewerEmail, bundle, report, apply });
    const flush = batches({
      client,
      objects,
      environment,
      progressSha256,
      reviewerEmail,
      apply,
      report,
      attachments,
      references: bundle.references,
      log,
    });
    let seen = 0;
    const queue = [];
    for await (const entry of bundle.projects()) {
      if (limit && seen++ >= limit) break;
      if (apply && done.has(entry.project.identity.key)) {
        report.resumed++;
        continue;
      }
      queue.push(entry);
      if (queue.length === batchSize) await flush(queue.splice(0));
    }
    await flush(queue.splice(0));
    report.finishedAt = new Date().toISOString();
    await objects.report(report);
    log(JSON.stringify(report));
  } catch (error) {
    await client.finish(false).catch(() => {});
    report.error = error.message;
    await objects.report(report);
    throw error;
  }
  if (report.failures.length > 0)
    throw new Error(
      `${report.failures.length} projects require reconciliation; see the retained report ${reportKey(report)}`,
    );
}

/** Checks the reviewer, restores reference rows and reads the progress of earlier runs. */
async function prepare(client, { environment, reviewerEmail, bundle, report, apply }) {
  await client.begin();
  await initialize(client, environment);
  if (reviewerEmail !== undefined) await getReviewer(client, reviewerEmail);
  report.references = await restoreReferences(client, bundle.references);
  const done = await loadProgress(client, report.progressSha256);
  await client.finish(apply);
  return done;
}
