import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { TestContext } from "node:test";

const source = resolve(import.meta.dirname, "../..");
export const dbUrl = "postgresql://dev:dev_password@127.0.0.1:15432/especes_pro_3731";
export const s3Endpoint = "http://127.0.0.1:19000";

const commandStub = `#!${process.execPath}
const { appendFileSync, existsSync } = require("node:fs");
const { basename, join } = require("node:path");
const command = basename(process.argv[1]);
const args = process.argv.slice(2);
const root = process.cwd();
const configFiles = [join(root, "compose.dev.yml")];
const override = join(root, "compose.dev.override.yml");
const withOverride = existsSync(override);
if (withOverride) configFiles.push(override);
appendFileSync(join(root, "calls"), JSON.stringify({ command, args, env: process.env }) + "\\n");
const mode = readMode();
function readMode() {
  const path = join(root, "mode");
  return existsSync(path) ? require("node:fs").readFileSync(path, "utf8") : "";
}
if (command === "docker") {
  if (args[0] === "context" && args[1] === "show") {
    console.log("default");
  } else if (args[0] === "context" && args[1] === "inspect") {
    console.log(mode === "remote" ? "ssh://fixture.invalid" : "unix:///fixture.sock");
  } else if (args[0] === "--host" && args[1] === "unix:///fixture.sock" && args[2] === "compose") {
    if (!configFiles.every((file) => args.includes(file))) process.exit(1);
    console.log(args.at(-1) === "db" ? "d".repeat(64) : "a".repeat(64));
  } else if (args[0] === "--host" && args[1] === "unix:///fixture.sock" && args[2] === "inspect") {
    const db = args.at(-1).startsWith("d");
    const wrongCheckout = mode === (db ? "wrong-db-checkout" : "wrong-s3-checkout");
    const hostIp = mode === "wildcard" ? "0.0.0.0" : "127.0.0.1";
    const containerPort = db ? "5432/tcp" : "9000/tcp";
    const hostPort = db ? (withOverride ? "15432" : "5432") : (withOverride && mode !== "wrong-port" ? "19000" : "9000");
    console.log(JSON.stringify([{
      State: { Running: true },
      Config: { Labels: {
        "com.docker.compose.project.working_dir": wrongCheckout ? "/elsewhere" : root,
        "com.docker.compose.project.config_files": configFiles.join(","),
        "com.docker.compose.service": db ? "db" : "s3",
      } },
      NetworkSettings: { Ports: { [containerPort]: [{ HostIp: hostIp, HostPort: hostPort }] } },
    }]));
  } else {
    process.exit(1);
  }
}
if (command === "psql" && mode === "unavailable-db") process.exit(1);
if (command === "aws" && mode === "missing-bucket") process.exit(1);
`;

export function fixture(t: TestContext, withOverride = true) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "pitchou-local-data-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, "bin");
  mkdirSync(bin);
  mkdirSync(join(root, "scripts/local-data"), { recursive: true });
  for (const file of [
    "justfile",
    "compose.dev.yml",
    "scripts/local-data.ts",
    "scripts/local-data/targets.ts",
  ]) {
    copyFileSync(join(source, file), join(root, file));
  }
  if (withOverride) writeFileSync(join(root, "compose.dev.override.yml"), "");
  const stub = join(bin, "stub");
  writeFileSync(stub, commandStub, { mode: 0o755 });
  for (const command of ["docker", "psql", "aws", "corepack"]) {
    symlinkSync(stub, join(bin, command));
  }

  return (recipe: string, overrides: NodeJS.ProcessEnv = {}, mode = "") => {
    writeFileSync(join(root, "mode"), mode);
    const env = {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: root,
      DATABASE_URL: withOverride
        ? dbUrl.replace("127.0.0.1", "localhost")
        : "postgresql://dev:dev_password@localhost:5432/especes_pro_3731",
      AWS_ENDPOINT_URL_S3: withOverride ? s3Endpoint : "http://localhost:9000",
      S3_BUCKET: "pitchou-dev",
      ...overrides,
    };
    const result = spawnSync(
      "just",
      ["--no-dotenv", "--justfile", join(root, "justfile"), recipe],
      {
        cwd: root,
        encoding: "utf8",
        env,
      },
    );
    assert.ifError(result.error);
    const log = join(root, "calls");
    const calls = readCalls(log);
    rmSync(log, { force: true });
    return { ...result, calls, writes: calls.filter(isWrite) };
  };
}

type Call = { command: string; args: string[]; env: NodeJS.ProcessEnv };

function readCalls(log: string): Call[] {
  try {
    return readFileSync(log, "utf8")
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line) as Call);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

function isWrite({ command, args }: Call) {
  return (
    (command === "psql" && args.at(-1)?.startsWith("DROP")) ||
    (command === "aws" && args.includes("rm")) ||
    command === "corepack"
  );
}
