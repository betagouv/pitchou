import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const DATABASE_NAME = "especes_pro_3731";
const BUCKET = "pitchou-dev";
const DATABASE_URL_PATTERN =
  /^postgres(?:ql)?:\/\/dev:dev_password@(?:localhost|127\.0\.0\.1)(?::([0-9]{1,5}))?\/especes_pro_3731$/u;
const S3_ENDPOINT_PATTERN = /^http:\/\/(?:localhost|127\.0\.0\.1):([0-9]{1,5})\/?$/u;

function portNumber(port: string | undefined, variable: string): number {
  const value = Number(port);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`Set ${variable} to the local Compose target from .env.example.`);
  }
  return value;
}

export function databaseTarget(url: string | undefined) {
  const match = DATABASE_URL_PATTERN.exec(url ?? "");
  const port = portNumber(match ? (match[1] ?? "5432") : undefined, "DATABASE_URL");
  return { port, url: `postgresql://dev:dev_password@127.0.0.1:${port}/${DATABASE_NAME}` };
}

export function storageTarget(endpoint: string | undefined, bucket: string | undefined) {
  if (bucket !== BUCKET) throw new Error(`Set S3_BUCKET to ${BUCKET} for local data recipes.`);
  const port = portNumber(S3_ENDPOINT_PATTERN.exec(endpoint ?? "")?.[1], "AWS_ENDPOINT_URL_S3");
  return { port, endpoint: `http://127.0.0.1:${port}`, bucket };
}

type PublishedService = { name: "db" | "s3"; containerPort: number; hostPort: number };
type Container = {
  State?: { Running?: boolean };
  Config?: { Labels?: Record<string, string> };
  NetworkSettings?: { Ports?: Record<string, Array<{ HostIp: string; HostPort: string }> | null> };
};

export function verifyLocalServices(root: string, services: PublishedService[]) {
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    DOCKER_CONFIG: process.env.DOCKER_CONFIG,
  };
  const docker = (args: string[]) => {
    try {
      return execFileSync("docker", args, {
        cwd: root,
        env,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 10_000,
      }).trim();
    } catch (cause) {
      throw new Error(
        "Could not inspect the local Docker Compose stack. Check Docker and just docker-up.",
        { cause },
      );
    }
  };
  let socket = process.env.DOCKER_HOST;
  if (process.env.DOCKER_CONTEXT || !socket) {
    const context = process.env.DOCKER_CONTEXT || docker(["context", "show"]);
    socket = docker(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}", context]);
  }
  if (!socket.startsWith("unix:///") || socket.includes("\n")) {
    throw new Error("Local data recipes require a Docker context using a local Unix socket.");
  }

  const configFiles = [join(root, "compose.dev.yml")];
  const override = join(root, "compose.dev.override.yml");
  if (existsSync(override)) configFiles.push(override);
  const localDocker = ["--host", socket];
  const compose = [
    ...localDocker,
    "compose",
    "--project-directory",
    root,
    "--env-file",
    "/dev/null",
    ...configFiles.flatMap((path) => ["-f", path]),
  ];
  for (const service of services) {
    const id = docker([...compose, "ps", "--quiet", "--status", "running", service.name]);
    const message = `Expected this checkout's running Compose service ${service.name} on 127.0.0.1:${service.hostPort}. Check just docker-up and the port mapping.`;
    if (!/^[a-f0-9]{64}$/u.test(id)) throw new Error(message);
    const [container] = JSON.parse(
      docker([...localDocker, "inspect", "--type", "container", id]),
    ) as Container[];
    const labels = container?.Config?.Labels;
    const bindings = container?.NetworkSettings?.Ports?.[`${service.containerPort}/tcp`];
    if (
      !container?.State?.Running ||
      labels?.["com.docker.compose.project.working_dir"] !== root ||
      labels["com.docker.compose.project.config_files"] !== configFiles.join(",") ||
      labels["com.docker.compose.service"] !== service.name ||
      !bindings?.some(
        ({ HostIp, HostPort }) => HostIp === "127.0.0.1" && HostPort === String(service.hostPort),
      )
    ) {
      throw new Error(message);
    }
  }
}
