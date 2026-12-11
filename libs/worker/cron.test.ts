import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";

// `test`, not `[`: Scalingo's one-off launcher greps the command and logs "Invalid regular expression" on `[`.
const adminGuard = 'test "$PITCHOU_APP" = "admin" || ';
const pauseGuard = 'test "$PAUSE_DN_SYNC_AND_EMAILS" = "true" || ';

async function cronJobs() {
  const cron = new URL("../../cron.json", import.meta.url);
  const { jobs } = JSON.parse(await readFile(cron, "utf8")) as { jobs: { command: string }[] };
  return jobs.map(({ command }) => {
    // Drop the five cron schedule fields.
    const shell = command.split(" ").slice(5).join(" ");
    return {
      script: shell.match(/tsx (\S+)/u)?.[1],
      guards: shell.slice(0, shell.indexOf("pnpm ")),
    };
  });
}

type GuardEnv = { PITCHOU_APP?: string; PAUSE_DN_SYNC_AND_EMAILS?: string };

function runGuarded(guards: string, guardEnv: GuardEnv) {
  const { PITCHOU_APP: _app, PAUSE_DN_SYNC_AND_EMAILS: _pause, ...env } = process.env;
  const result = spawnSync("sh", ["-c", `${guards}sh -c 'echo ran; exit 3'`], {
    env: { ...env, ...guardEnv },
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout };
}

const ran = { status: 3, stdout: "ran\n" };
const skipped = { status: 0, stdout: "" };

test("the admin app runs no scheduled job, and only the DN sync and the e-mails can be paused", async () => {
  expect(await cronJobs(), "decide which guards a new job needs").toEqual([
    { script: "sync-demarche-numerique.ts", guards: adminGuard + pauseGuard },
    { script: "aarri/delete-evenements.ts", guards: adminGuard },
    { script: "delete-expired-sessions.ts", guards: adminGuard },
    { script: "send-dossier-notification-emails.ts", guards: adminGuard + pauseGuard },
  ]);
});

test("the guards run the job and keep its exit code outside the admin app unless paused", () => {
  const guards = adminGuard + pauseGuard;
  expect(runGuarded(guards, {})).toEqual(ran);
  expect(runGuarded(guards, { PITCHOU_APP: "instructeur" })).toEqual(ran);
  expect(runGuarded(guards, { PITCHOU_APP: "ADMIN" })).toEqual(ran);
  expect(runGuarded(guards, { PAUSE_DN_SYNC_AND_EMAILS: "false" })).toEqual(ran);
  expect(runGuarded(guards, { PAUSE_DN_SYNC_AND_EMAILS: "TRUE" })).toEqual(ran);
});

test("the guards skip the job and succeed on the admin app or when paused", () => {
  const guards = adminGuard + pauseGuard;
  expect(runGuarded(guards, { PITCHOU_APP: "admin" })).toEqual(skipped);
  expect(runGuarded(guards, { PITCHOU_APP: "admin", PAUSE_DN_SYNC_AND_EMAILS: "false" })).toEqual(
    skipped,
  );
  expect(runGuarded(guards, { PAUSE_DN_SYNC_AND_EMAILS: "true" })).toEqual(skipped);
  expect(
    runGuarded(guards, { PITCHOU_APP: "instructeur", PAUSE_DN_SYNC_AND_EMAILS: "true" }),
  ).toEqual(skipped);
  expect(runGuarded(adminGuard, { PITCHOU_APP: "admin" })).toEqual(skipped);
});
