import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Permission } from "@pitchou/types/permissions.ts";

const mocks = vi.hoisted(() => ({ results: vi.fn(), spawn: vi.fn() }));
vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));
vi.mock("@pitchou/server/database.ts", () => ({
  getDemarcheNumerique88444SynchronizationResults: mocks.results,
}));
vi.mock("#lib/server/writeAccess.ts", () => ({
  withAdminWriteAccess: async (_locals: App.Locals, _permission: Permission, run: () => unknown) =>
    run(),
}));

let GET: typeof import("./+server.ts").GET;
let POST: typeof import("./+server.ts").POST;
const timestamp = "2026-11-22T12:00:00.000Z";
const historicalFailure = "Synthetic internal synchronization error";

function status(permissions: Permission[] | null, offset = 0) {
  return GET({
    locals: { user: permissions && { permissions } },
    url: new URL(`http://localhost/api/synchronisation-dn?logOffset=${offset}`),
  } as Parameters<typeof GET>[0]);
}

beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
  mocks.results.mockResolvedValue([
    { success: false, timestamp: new Date(timestamp), error: historicalFailure },
  ]);
  ({ GET, POST } = await import("./+server.ts"));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test("requires an admin session to read synchronization progress", async () => {
  await expect(status(null)).rejects.toMatchObject({ status: 401 });
  await expect(status([])).rejects.toMatchObject({ status: 403 });
  expect(mocks.results).not.toHaveBeenCalled();
});

test("the status response omits stored error details for viewers and operators", async () => {
  const summary = { running: false, lastRun: null, results: [{ success: false, timestamp }] };
  const viewer = await status(["admin:access"]);
  expect(viewer.headers.get("cache-control")).toBe("private, no-store");
  expect(await viewer.json()).toEqual(summary);

  const operator = () => status(["admin:access", "admin:sync:run"]);
  const historical = await operator();
  expect(historical.headers.get("cache-control")).toBe("private, no-store");
  expect(await historical.json()).toEqual({
    ...summary,
    diagnostics: {
      lastModified: null,
      exitCode: null,
      logChunk: "",
      logOffset: 0,
      logTruncated: false,
    },
  });
});

test("only an operator can read the live log buffer and run parameters", async () => {
  const child = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
  });
  mocks.spawn.mockReturnValue(child);
  vi.stubEnv("DEMARCHE_SIMPLIFIEE_API_TOKEN", "synthetic");
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  const permissions: Permission[] = ["admin:access", "admin:sync:run"];
  const cutoff = "2024-01-02T12:00:00.000Z";
  const response = await POST({
    locals: { user: { permissions } },
    request: new Request("http://localhost/api/synchronisation-dn", {
      method: "POST",
      body: JSON.stringify({ lastModified: cutoff }),
    }),
  } as Parameters<typeof POST>[0]);
  expect(response.status).toBe(202);
  const log = "Dossiers récupérés 10\n";
  child.stdout.emit("data", Buffer.from(log));

  const readOnly = await (await status(["admin:access"])).json();
  expect(readOnly).toEqual({
    running: true,
    lastRun: { startedAt: expect.any(String), finishedAt: null, failed: false },
    results: [{ success: false, timestamp }],
  });
  expect(await (await status(permissions, 8)).json()).toMatchObject({
    running: true,
    diagnostics: { lastModified: cutoff, logChunk: log.slice(8), logOffset: log.length },
  });
  child.emit("exit", 1);
  expect(await (await status(["admin:access"])).json()).toMatchObject({
    running: false,
    lastRun: { failed: true, finishedAt: expect.any(String) },
  });
});
