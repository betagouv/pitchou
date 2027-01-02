import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import {
  admin,
  checkProcesses,
  checkScheduler,
  runningWeb,
  deployment,
  instructeur,
  scalingo,
  webCount,
  type App,
  type Command,
} from "./staging-reset/scalingo.ts";

import { healthy, waitForHealth } from "./staging-reset/health.ts";

const maintenance = "PITCHOU_STAGING_RESET";
const script = "pnpm --filter @pitchou/database exec node --import tsx scripts/staging.ts";

async function confirm() {
  if (!process.stdin.isTTY) throw new Error("Run just staging-reset in an interactive terminal.");
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log("This erases ALL staging data, Onagre reports and S3 files. No backup is created.");
    console.log("Pause deployments and coordinate with the team before proceeding.");
    return (
      (await prompt.question(`Type ${instructeur} to reset both staging apps: `)) === instructeur
    );
  } finally {
    prompt.close();
  }
}

function run(cli: Command, app: App, action: string, args = "") {
  const output = cli(app, "run", "--silent", `${script} ${action}${args}`);
  if (!output.split(/\r?\n/u).includes(`pitchou-staging ${action} complete`))
    throw new Error(`Missing staging ${action} confirmation. Check the deployed version and logs.`);
}

export async function resetStaging(
  cli: Command,
  approve: () => Promise<boolean>,
  probe: typeof healthy,
  wait = () => delay(3000),
) {
  const revision = deployment(cli, instructeur);
  const verifyRevision = () => {
    if (deployment(cli, admin) !== revision || deployment(cli, instructeur) !== revision)
      throw new Error("Deploy the same staging revision to both apps and pause deployments.");
  };
  const counts = { [instructeur]: webCount(cli, instructeur), [admin]: webCount(cli, admin) };
  const checkRunning = () => {
    verifyRevision();
    for (const app of [admin, instructeur] as const) {
      checkScheduler(cli, app);
      checkProcesses(cli, app, counts[app]);
    }
  };
  const scale = (app: App, count: number) => cli(app, "scale", "--synchronous", `web:${count}`);
  checkRunning();
  if (!(await approve())) throw new Error("Cancelled before maintenance.");
  console.log("Checking the deployed reset script, database, bucket and administrator settings.");
  // Older images wipe data on restart. Never scale or edit their environment.
  run(cli, admin, "check-admin");
  run(cli, instructeur, "check");
  checkRunning();
  const token = randomUUID();
  const checkPause = () => {
    if (cli(instructeur, "env-get", maintenance) !== token)
      throw new Error("The staging maintenance flag changed.");
  };
  console.log(
    `Original web counts: ${instructeur}=${counts[instructeur]}, ${admin}=${counts[admin]}.`,
  );
  console.log("Maintenance ID: " + token);
  console.log("Stopping both staging apps and pausing scheduled jobs.");
  try {
    scale(admin, 0);
    scale(instructeur, 0);
    verifyRevision();
    cli(instructeur, "env-set", `${maintenance}=${token}`);
    checkPause();
    verifyRevision();
    for (const app of [admin, instructeur] as const) checkProcesses(cli, app, 0);

    console.log("Clearing staging, running migrations and loading demo data.");
    run(cli, instructeur, "reset", ` --confirm=${instructeur} --maintenance=${token}`);
    console.log("Reset confirmed. If restoration fails, do not repeat the reset.");
    for (const app of [instructeur, admin] as const) {
      checkPause();
      verifyRevision();
      console.log(`Restoring ${app} and checking HTTP readiness.`);
      scale(app, counts[app]);
      await waitForHealth(cli, app, counts[app], probe, wait);
    }
    const previous = runningWeb(cli, instructeur);
    if (previous.length !== counts[instructeur])
      throw new Error("Unexpected Instructeur web count.");
    checkPause();
    verifyRevision();
    cli(instructeur, "env-unset", maintenance);
    // Changing an environment variable can restart Instructeur.
    await waitForHealth(cli, instructeur, counts[instructeur], probe, wait, previous);
    await waitForHealth(cli, admin, counts[admin], probe, wait);
    verifyRevision();
    console.log("Staging reset complete. Verify admin sign-in and demo attachments.");
  } catch (error) {
    console.error("Maintenance interrupted. Check both apps and PITCHOU_STAGING_RESET.");
    console.error("Follow documentation/ci.md before resuming jobs or restarting a stopped app.");
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await resetStaging(scalingo, confirm, healthy);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Staging reset failed.");
    process.exitCode = 1;
  }
}
