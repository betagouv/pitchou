import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";

// `test`, not `[`: Scalingo's one-off launcher greps the command and logs "Invalid regular expression" on `[`.
const guard = 'test "$PAUSE_DN_SYNC_AND_EMAILS" = "true" || ';

async function cronCommands() {
  const cron = new URL("../../cron.json", import.meta.url);
  const { jobs } = JSON.parse(await readFile(cron, "utf8")) as { jobs: { command: string }[] };
  // Drop the five cron schedule fields.
  return jobs.map(({ command }) => command.split(" ").slice(5).join(" "));
}

function runGuarded(paused: string | undefined) {
  const { PAUSE_DN_SYNC_AND_EMAILS: _, ...env } = process.env;
  const result = spawnSync("sh", ["-c", `${guard}sh -c 'echo ran; exit 3'`], {
    env: paused === undefined ? env : { ...env, PAUSE_DN_SYNC_AND_EMAILS: paused },
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout };
}

test("only the DN sync and the e-mail jobs are guarded, and a new job must choose", async () => {
  const commands = await cronCommands();
  const guarded = commands
    .filter((command) => command.startsWith(guard))
    .map((command) => command.match(/tsx (\S+)/u)?.[1]);
  expect(guarded).toEqual(["sync-demarche-numerique.ts", "send-dossier-notification-emails.ts"]);
  expect(commands, "decide whether the new job must be paused").toHaveLength(4);
});

test("the guard runs the job and keeps its exit code unless the switch is exactly true", () => {
  expect(runGuarded(undefined)).toEqual({ status: 3, stdout: "ran\n" });
  expect(runGuarded("false")).toEqual({ status: 3, stdout: "ran\n" });
  expect(runGuarded("TRUE")).toEqual({ status: 3, stdout: "ran\n" });
});

test("the guard skips the job and succeeds when the switch is true", () => {
  expect(runGuarded("true")).toEqual({ status: 0, stdout: "" });
});
