/** The prefix of the run reports in the private bucket. */
export const reportPrefix = "onagre-import/";

/**
 * SQLSTATEs that a rerun of the same command fixes: lock timeout, statement timeout, deadlock and
 * serialization failure. They do not require reconciliation.
 */
export const retryableCodes = new Set(["55P03", "57014", "40P01", "40001"]);

/** The run report, retained in the private bucket. Each run writes its own copy. */
export function createReport({
  apply,
  environment,
  sha256,
  progressSha256,
  bundle,
  reviewerEmail,
}) {
  return {
    mode: apply ? "apply" : "dry-run",
    environment,
    bundleSha256: sha256,
    progressSha256,
    reviewedThrough: bundle.reviewedThrough,
    ...(bundle.part ? { part: bundle.part } : {}),
    reviewerGrant: reviewerEmail !== undefined,
    startedAt: new Date().toISOString(),
    projects: 0,
    demandes: 0,
    resumed: 0,
    created: 0,
    updated: 0,
    deleted: 0,
    preservedEdits: 0,
    batches: 0,
    failures: [],
    demandeDetails: [],
    enrichment: [],
  };
}

/** One object per run in the private bucket: a later run never overwrites an earlier report. */
export function reportKey(report) {
  return `${reportPrefix}${report.bundleSha256}/${report.mode}-${report.startedAt.replaceAll(":", "-")}.json`;
}

/** A failed project, with the look-alike Pitchou dossiers that stopped it, if any. */
export function recordFailure(report, entry, error) {
  report.failures.push({
    projectKey: entry.project.identity.key,
    message: error.message,
    code: error.code,
    ...(error.reconciliation ? { reconciliation: error.reconciliation } : {}),
  });
}

const fields = (outcome, list, key = outcome.sourceKey) =>
  (outcome[list] ?? []).map((field) => `${key}.${field}`);

/**
 * Adds the imported demandes to the counters, and lists each demande whose replay updated fields
 * or kept local edits (`<sourceKey>.<field>`), kept records deleted in Pitchou, retained records
 * removed from the source, or left the demande without its own instructor group.
 */
export function tallyResults(report, results) {
  report.demandes += results.length;
  const projects = new Set();
  for (const result of results) {
    if (result.enrichment)
      report.enrichment.push({
        dossierId: result.dossierId,
        sourceKey: result.sourceKey,
        ...result.enrichment,
      });
    for (const outcome of result.outcomes) {
      if (outcome.status === "created") report.created++;
      if (outcome.status === "updated") report.updated++;
      if (outcome.status === "deleted") report.deleted++;
    }
    const updated = result.outcomes.flatMap((outcome) => fields(outcome, "updated"));
    const preserved = result.outcomes.flatMap((outcome) => fields(outcome, "preserved"));
    // The demandes of a project share its row: report its fields once.
    if (result.projectOutcome && !projects.has(result.projectKey)) {
      projects.add(result.projectKey);
      updated.unshift(...fields(result.projectOutcome, "updated", result.projectKey));
      preserved.unshift(...fields(result.projectOutcome, "preserved", result.projectKey));
    }
    report.preservedEdits += preserved.length;
    const deleted = result.outcomes
      .filter((outcome) => outcome.status === "deleted")
      .map((outcome) => outcome.sourceKey);
    const retainedRemovedRecords = result.retainedRemovedRecords ?? [];
    if (
      [updated, preserved, deleted, retainedRemovedRecords].some((list) => list.length > 0) ||
      result.serviceGroup
    )
      report.demandeDetails.push({
        dossierId: result.dossierId,
        sourceKey: result.sourceKey,
        updated,
        preserved,
        deleted,
        retainedRemovedRecords,
        serviceGroup: result.serviceGroup ?? null,
      });
  }
}

const counters = ({ projects, demandes, resumed, created, updated, deleted, preservedEdits }) => ({
  projects,
  demandes,
  resumed,
  created,
  updated,
  deleted,
  preservedEdits,
});

/** The line logged after each batch. */
export function batchSummary(report, { batch, size, newFailures }) {
  return { batch, size, newFailures, ...counters(report), failures: report.failures.length };
}

const retryableFailures = (report) =>
  report.failures.filter((failure) => retryableCodes.has(failure.code)).length;

/**
 * The line logged when a run ends: counters and the report key. The project names and people the
 * report holds stay out of the application logs.
 */
export function runSummary(report) {
  return {
    mode: report.mode,
    environment: report.environment,
    ...(report.part ? { part: report.part } : {}),
    ...counters(report),
    batches: report.batches,
    failures: report.failures.length,
    retryableFailures: retryableFailures(report),
    ...(report.error ? { error: report.error } : {}),
    reportKey: reportKey(report),
  };
}

/** Tells the failures that a rerun fixes apart from those that require reconciliation. */
export function failureMessage(report) {
  const retryable = retryableFailures(report);
  const others = report.failures.length - retryable;
  return [
    ...(others > 0 ? [`${others} projects require reconciliation`] : []),
    ...(retryable > 0
      ? [
          `${retryable} projects failed on a transient database error (${[...retryableCodes].join(", ")}): rerun the same command to retry them`,
        ]
      : []),
    `see the retained report ${reportKey(report)}`,
  ].join("; ");
}
