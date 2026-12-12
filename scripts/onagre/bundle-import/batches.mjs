import { initialize } from "../local-import/connection.mjs";
import { importSamples } from "../local-import/run.mjs";
import { restoreReferences } from "./references.mjs";
import { recordProgress } from "./progress.mjs";
import { batchSummary, recordFailure, tallyResults } from "./report.mjs";

/** The full report is also saved every this many batches, so a killed run leaves a recent copy. */
export const checkpointEvery = 25;

const connectionCodes = new Set([
  "57P01",
  "57P02",
  "57P03",
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "ETIMEDOUT",
  "EPIPE",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EAI_AGAIN",
]);
const connectionMessages =
  /Connection terminated|connection error|Timeout acquiring a connection|not queryable/iu;

/** SQLSTATE class 08, server shutdowns, socket errors and lost pg or Knex connections. */
export function isConnectionError(error) {
  for (let cause = error, depth = 0; cause && depth < 5; cause = cause.cause, depth++) {
    const code = String(cause.code ?? "");
    if (
      code.startsWith("08") ||
      connectionCodes.has(code) ||
      cause.name === "KnexTimeoutError" ||
      connectionMessages.test(cause.message ?? "")
    )
      return true;
  }
  return false;
}

function stopOnConnectionLoss(error, apply) {
  if (!isConnectionError(error)) return;
  throw new Error(
    `Lost the database connection (${error.code ?? error.message}); the run stopped. ${
      apply
        ? "Committed projects are recorded in onagre_import.import_progress: rerun the same command to resume."
        : "Rerun the dry run."
    }`,
    { cause: error },
  );
}

/**
 * Imports queued projects batch by batch. Each batch is its own transaction, committed by apply
 * and rolled back by a dry run, so no lock outlives a batch. A failed batch is retried project by
 * project, and failures are collected; a lost database connection stops the run instead.
 */
export function batches({
  client,
  objects,
  environment,
  progressSha256,
  reviewerEmail,
  apply,
  report,
  attachments,
  references = [],
  importProjects = importSamples,
  log = console.log,
}) {
  async function batch(items) {
    await client.begin();
    try {
      await initialize(client, environment);
      // A dry run rolled back the reference rows restored while preparing the run.
      if (!apply) await restoreReferences(client, references);
      const files = [];
      const results = await importProjects(
        client,
        items.map((entry) => entry.project),
        reviewerEmail,
        { files, attachments },
      );
      if (apply) {
        // A failed DB commit can only leave immutable, unreferenced attachment objects.
        await objects.upload(files);
        await recordProgress(
          client,
          progressSha256,
          items.map((entry) => entry.project.identity.key),
        );
      }
      await client.finish(apply);
      report.projects += items.length;
      tallyResults(report, results);
      report.batches++;
    } catch (error) {
      // A broken connection cannot roll back; the next transaction reports it.
      await client.finish(false).catch(() => {});
      throw error;
    }
  }
  let flushes = 0;
  return async function flush(items) {
    if (items.length === 0) return;
    const failures = report.failures.length;
    try {
      await batch(items);
    } catch (error) {
      stopOnConnectionLoss(error, apply);
      if (items.length === 1) recordFailure(report, items[0], error);
      else
        for (const entry of items) {
          try {
            await batch([entry]);
          } catch (error) {
            stopOnConnectionLoss(error, apply);
            recordFailure(report, entry, error);
          }
        }
    }
    flushes++;
    log(
      JSON.stringify(
        batchSummary(report, {
          batch: flushes,
          size: items.length,
          newFailures: report.failures.length - failures,
        }),
      ),
    );
    if (flushes % checkpointEvery === 0) await objects.report(report);
  };
}
