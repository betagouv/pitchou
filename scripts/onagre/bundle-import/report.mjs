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
  return `onagre-import/${report.bundleSha256}/${report.mode}-${report.startedAt.replaceAll(":", "-")}.json`;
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

/**
 * Adds the imported demandes to the counters, and lists each demande whose replay kept local edits
 * (`<sourceKey>.<field>`), kept records deleted in Pitchou, retained records removed from the
 * source, or left the demande without its own instructor group.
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
    const preserved = result.outcomes.flatMap((outcome) =>
      outcome.preserved.map((field) => `${outcome.sourceKey}.${field}`),
    );
    // The demandes of a project share its row: report its preserved fields once.
    if (result.projectOutcome && !projects.has(result.projectKey)) {
      projects.add(result.projectKey);
      preserved.unshift(
        ...result.projectOutcome.preserved.map((field) => `${result.projectKey}.${field}`),
      );
    }
    report.preservedEdits += preserved.length;
    const deleted = result.outcomes
      .filter((outcome) => outcome.status === "deleted")
      .map((outcome) => outcome.sourceKey);
    const retainedRemovedRecords = result.retainedRemovedRecords ?? [];
    if (
      [preserved, deleted, retainedRemovedRecords].some((list) => list.length > 0) ||
      result.serviceGroup
    )
      report.demandeDetails.push({
        dossierId: result.dossierId,
        sourceKey: result.sourceKey,
        preserved,
        deleted,
        retainedRemovedRecords,
        serviceGroup: result.serviceGroup ?? null,
      });
  }
}

/** The line logged after each batch; the full report is logged once, at the end. */
export function batchSummary(report, { batch, size, newFailures }) {
  const { projects, demandes, resumed, created, updated, deleted, preservedEdits } = report;
  return {
    batch,
    size,
    newFailures,
    projects,
    demandes,
    resumed,
    created,
    updated,
    deleted,
    preservedEdits,
    failures: report.failures.length,
  };
}
