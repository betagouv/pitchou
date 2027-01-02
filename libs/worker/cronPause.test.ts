import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";

async function cronCommands() {
  const cron = new URL("../../cron.json", import.meta.url);
  const { jobs } = JSON.parse(await readFile(cron, "utf8")) as { jobs: { command: string }[] };
  // Drop the five cron schedule fields.
  return jobs.map(({ command }) => command.split(" ").slice(5).join(" "));
}

function run(command: string, app?: string, paused?: string, environment?: string, reset?: string) {
  // Exercise the real shell conditions without letting any worker reach the database.
  const stub = 'PATH=/nonexistent\npnpm() { echo "$*"; return 3; }';
  const result = spawnSync("sh", ["-c", `${stub}\n${command}`], {
    env: {
      PUBLIC_PITCHOU_ENV: environment,
      PITCHOU_STAGING_RESET: reset,
      PATH: process.env.PATH,
      PITCHOU_APP: app,
      PAUSE_DN_SYNC_AND_EMAILS: paused,
    },
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout };
}

const commands = await cronCommands();
const skipped = { status: 0, stdout: "" };

test("each scheduled worker has an explicit pause policy", () => {
  expect(commands.map((command) => command.match(/tsx (\S+)/u)?.[1]).sort()).toEqual([
    "aarri/delete-evenements.ts",
    "delete-expired-sessions.ts",
    "send-dossier-notification-emails.ts",
    "sync-demarche-numerique.ts",
  ]);
  // Scalingo's launcher treats an opening bracket as an invalid regular expression.
  for (const command of commands) expect(command).not.toContain("[");
});

test.each(commands)("only instructeur starts the scheduled worker in %s", (command) => {
  for (const app of ["admin", undefined, "unknown"]) {
    expect(run(command, app, "true")).toEqual(skipped);
    expect(run(command, app, "false")).toEqual(skipped);
  }
});

test.each(commands)("instructeur respects the pause and worker exit code in %s", (command) => {
  const ran = { status: 3, stdout: `${command.split("pnpm ")[1]}\n` };
  for (const paused of [undefined, "false", "TRUE"]) {
    expect(run(command, "instructeur", paused)).toEqual(ran);
  }
  const pausable =
    command.includes("sync-demarche-numerique.ts") ||
    command.includes("send-dossier-notification-emails.ts");
  expect(run(command, "instructeur", "true")).toEqual(pausable ? skipped : ran);
});

test.each(commands)("only staging pauses every job during a reset in %s", (command) => {
  const running = run(command, "instructeur");
  expect(run(command, "instructeur", undefined, "staging", "token")).toEqual(skipped);
  expect(run(command, "instructeur", undefined, "staging")).toEqual(running);
  expect(run(command, "instructeur", undefined, "production", "token")).toEqual(running);
});
