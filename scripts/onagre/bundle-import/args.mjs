import { reportPrefix } from "./report.mjs";

const usages = {
  staging:
    "Usage: staging-import.mjs [--apply] bundle.json.gz SHA256 [reviewer@email] [dry-run-project-limit]",
  production:
    "Usage: production-import.mjs --confirm-database=<database name> [--apply] bundle.json.gz SHA256 [dry-run-project-limit]",
};
const confirmation = "--confirm-database=";

/**
 * Parses the command line. On staging the reviewer is optional: without it, existing access is
 * left unchanged and group routing alone assigns the imported dossiers. Production grants no
 * reviewer access and requires the operator to confirm the database name.
 */
export function parseArguments(argv, environment) {
  const usage = usages[environment];
  if (!usage) throw new Error(`Unsupported bundle environment: ${environment}`);
  const confirmations = argv.filter((arg) => arg.startsWith(confirmation));
  const args = argv.filter((arg) => !arg.startsWith(confirmation));
  const apply = args[0] === "--apply";
  if (apply) args.shift();
  const [path, sha256, ...rest] = args;
  if (environment === "production" && rest.some((arg) => arg.includes("@")))
    throw new Error(`A production import grants no reviewer access. ${usage}`);
  const reviewerEmail = rest[0]?.includes("@") ? rest.shift() : undefined;
  const [limit, ...extra] = rest;
  const confirmDatabase = confirmations[0]?.slice(confirmation.length);
  if (
    !path ||
    !sha256 ||
    extra.length > 0 ||
    (limit !== undefined && (apply || !/^[1-9]\d*$/u.test(limit))) ||
    (environment === "production"
      ? confirmations.length !== 1 || !confirmDatabase
      : confirmations.length > 0)
  )
    throw new Error(usage);
  return {
    apply,
    path,
    sha256,
    reviewerEmail,
    limit: Number(limit) || undefined,
    ...(environment === "production" ? { confirmDatabase } : {}),
  };
}

const reportsUsage = `Usage: reports.mjs <staging|production> list [bundle-sha256] | reports.mjs <staging|production> get ${reportPrefix}<bundle-sha256>/<mode>-<startedAt>.json`;
/** A report key, after the report prefix */
const reportName =
  /^[a-f0-9]{64}\/(?:apply|dry-run)-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z\.json$/u;

/** Parses the report command: list the run reports, or print one. No other object is reachable. */
export function parseReportArguments(argv) {
  const [environment, command, value, ...extra] = argv;
  if (!["staging", "production"].includes(environment) || extra.length > 0)
    throw new Error(reportsUsage);
  if (command === "list" && (value === undefined || /^[a-f0-9]{64}$/u.test(value)))
    return { environment, command, prefix: `${reportPrefix}${value ? `${value}/` : ""}` };
  if (
    command === "get" &&
    value?.startsWith(reportPrefix) &&
    reportName.test(value.slice(reportPrefix.length))
  )
    return { environment, command, key: value };
  throw new Error(reportsUsage);
}
