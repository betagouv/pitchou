import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { stagingTarget } from "../stagingTarget.ts";

export const instructeur = stagingTarget.app;
export const admin = stagingTarget.admin;
export type App = typeof instructeur | typeof admin;
export type Command = (app: App, ...args: string[]) => string;

export const scalingo: Command = (app, ...args) => {
  const result = spawnSync("scalingo", ["--region", "osc-secnum-fr1", "--app", app, ...args], {
    env: { HOME: process.env.HOME, PATH: process.env.PATH, USER: process.env.USER },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: args[0] === "run" ? 1800000 : 180000,
    maxBuffer: 8 * 1024 * 1024,
  });
  // A one-off can print email addresses or connection details even on failure.
  if (result.error || result.status !== 0)
    throw new Error(`Scalingo ${args[0]} failed on ${app}. Check your access and the app logs.`);
  return result.stdout.trim();
};

// The pinned Scalingo CLI prints tables. Never treat missing output as an idle app.
function rows(output: string, columns: string) {
  const [header, ...data] = output
    .split(/\r?\n/u)
    .filter((line) => !/^[┌└├─┬┴┼┘┐┤]+$/u.test(line))
    .map((line) => {
      if (!line.startsWith("│") || !line.endsWith("│"))
        throw new Error("Unexpected Scalingo output.");
      return line
        .slice(1, -1)
        .split("│")
        .map((cell) => cell.trim());
    });
  if (header?.join("|") !== columns || data.some((row) => row.length !== header.length))
    throw new Error("Unexpected Scalingo table.");
  return data;
}

export function deployment(cli: Command, app: App) {
  const [latest] = rows(cli(app, "deployments"), "ID|DATE|DURATION|USER|GIT REF|STATUS|IMAGE SIZE");
  if (latest?.[5] !== "success" || !/^[a-f0-9]{40}$/u.test(latest[4]))
    throw new Error(`Check the latest deployment on ${app}.`);
  return latest[4];
}

export function webCount(cli: Command, app: App) {
  if (
    cli(app, "env-get", "PUBLIC_PITCHOU_ENV") !== "staging" ||
    cli(app, "env-get", "PITCHOU_APP") !== (app === admin ? "admin" : "instructeur")
  )
    throw new Error(`Unexpected environment on ${app}.`);
  const [web, extra] = rows(cli(app, "scale"), "NAME|AMOUNT|SIZE|COMMAND");
  if (extra || web?.[0] !== "web" || !/^[1-9]\d*$/u.test(web[1]))
    throw new Error(`Expected an active web app on ${app}.`);
  return Number(web[1]);
}

export function checkScheduler(cli: Command, app: App) {
  const { jobs } = JSON.parse(
    readFileSync(new URL("../../cron.json", import.meta.url), "utf8"),
  ) as { jobs: { command: string }[] };
  const expected = jobs.map(({ command }) => command).sort();
  const actual = rows(cli(app, "cron-tasks"), "COMMAND|SIZE|LAST EXECUTION|NEXT EXECUTION")
    .map(([command]) => command)
    .sort();
  if (
    actual.length !== expected.length ||
    expected.some(
      (command, i) => command !== actual[i] || !command.includes("$PITCHOU_STAGING_RESET"),
    )
  )
    throw new Error(`Check the deployed scheduler on ${app} against cron.json.`);
}

function processes(cli: Command, app: App) {
  return rows(cli(app, "ps"), "NAME|STATUS|COMMAND|SIZE|CREATED AT");
}

export function runningWeb(cli: Command, app: App) {
  return processes(cli, app)
    .filter(([name, status]) => /^web-\d+$/u.test(name) && status === "running")
    .map((row) => row[4]);
}

export function checkProcesses(cli: Command, app: App, count: number) {
  const containers = processes(cli, app);
  if (
    containers.length !== count ||
    containers.some(([name, status]) => !/^web-\d+$/u.test(name) || status !== "running")
  )
    throw new Error(`Unexpected containers on ${app}. Check for running jobs or imports.`);
}
