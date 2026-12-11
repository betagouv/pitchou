import { closeDatabaseConnection } from "@pitchou/server/database.ts";
import { dispatchDossierNotificationEmails } from "@pitchou/server/dossierNotificationEmails.ts";
import { retryEmailIssues } from "@pitchou/server/emails/issues.ts";

try {
  // Only instructeur owns this queue worker. cron.json already skips admin; this also covers manual runs.
  if (process.env.PITCHOU_APP === "admin") {
    console.log(JSON.stringify({ skipped: "admin" }));
  } else {
    const result = await dispatchDossierNotificationEmails({
      dryRun: process.argv.includes("--dry-run"),
    });
    console.log(JSON.stringify(result));
    if ("failed" in result && result.failed) process.exitCode = 1;
    const issues = await retryEmailIssues({ dryRun: process.argv.includes("--dry-run") });
    console.log(JSON.stringify({ emailIssues: issues }));
    if ("failed" in issues && issues.failed) process.exitCode = 1;
  }
} finally {
  await closeDatabaseConnection();
}
