import { sentrySvelteKit } from "@sentry/sveltekit";
import { sveltekit } from "@sveltejs/kit/vite";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("@sentry/sveltekit", () => ({ sentrySvelteKit: vi.fn(() => []) }));
vi.mock("@sveltejs/kit/vite", () => ({ sveltekit: vi.fn(async () => []) }));

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test.each([
  ["admin", () => import("../../../admin/vite.config.ts")],
  ["instructeur", () => import("../../vite.config.ts")],
] as const)("%s isolates backend test builds from deployment settings", async (app, load) => {
  const loadEnvFile = vi.spyOn(process, "loadEnvFile").mockImplementation(() => {});
  vi.stubEnv("SENTRY_AUTH_TOKEN", "synthetic-token");
  const origin = "http://127.0.0.1:32649";
  vi.stubEnv(`ORIGIN_${app.toUpperCase()}`, origin);
  const { default: configure } = await load();

  const config = configure({ command: "build", mode: "backend-test" });
  expect(loadEnvFile).not.toHaveBeenCalled();
  expect(sentrySvelteKit).not.toHaveBeenCalled();
  expect(config.envDir).toBe(false);
  expect(sveltekit).toHaveBeenCalledWith(
    expect.objectContaining({
      env: { dir: "tests" },
      paths: { origin },
      tracing: { server: false },
    }),
  );

  configure({ command: "build", mode: "production" });
  expect(loadEnvFile).toHaveBeenCalledWith("../../.env");
  expect(sentrySvelteKit).toHaveBeenCalledWith(
    expect.objectContaining({ authToken: "synthetic-token" }),
  );
  expect(sveltekit).toHaveBeenLastCalledWith(
    expect.objectContaining({ tracing: { server: true } }),
  );
});
