const usage =
  "Usage: rapprochement.mjs (--staging | --confirm-database=<database name>) [--apply] production-bundle.json.gz SHA256";
const confirmation = "--confirm-database=";

/**
 * Parses the loader command line. Both targets read the reviewed production bundle: staging only
 * holds the refused projects when its database is a copy of production, kept across restarts.
 */
export function parseRapprochementArguments(argv, env) {
  const staging = argv.filter((arg) => arg === "--staging").length;
  const confirmations = argv.filter((arg) => arg.startsWith(confirmation));
  const args = argv.filter((arg) => arg !== "--staging" && !arg.startsWith(confirmation));
  const apply = args[0] === "--apply";
  if (apply) args.shift();
  const [path, sha256, ...extra] = args;
  const confirmDatabase = confirmations[0]?.slice(confirmation.length);
  if (
    !path ||
    !sha256 ||
    extra.length > 0 ||
    staging + confirmations.length !== 1 ||
    (confirmations.length === 1 && !confirmDatabase)
  )
    throw new Error(usage);
  if (staging && env.STAGING_KEEP_DATABASE !== "true")
    throw new Error(
      "Set STAGING_KEEP_DATABASE=true and restore the production copy first: a staging start wipes the database",
    );
  return staging
    ? { environment: "staging", apply, path, sha256 }
    : { environment: "production", apply, path, sha256, confirmDatabase };
}
