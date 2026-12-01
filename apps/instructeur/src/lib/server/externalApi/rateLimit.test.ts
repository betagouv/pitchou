import type { Handle } from "@sveltejs/kit/hooks";
import { admitApiKey } from "@pitchou/server/database/externalApi/keys.ts";
import { recordExternalApiRequest } from "@pitchou/server/database/externalApi/requests.ts";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createExternalApiHandler } from "../externalApi.ts";
import { createExternalApiRateLimiter } from "./rateLimit.ts";

vi.mock("@pitchou/server/database/externalApi/keys.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@pitchou/server/database/externalApi/keys.ts")>()),
  admitApiKey: vi.fn(),
}));
vi.mock("@pitchou/server/database/externalApi/requests.ts", () => ({
  recordExternalApiRequest: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

test("refills the configured burst budget and caps accumulation during idle time", () => {
  vi.stubEnv("EXTERNAL_API_REQUESTS_PER_SECOND", "2");
  vi.stubEnv("EXTERNAL_API_REQUEST_BURST", "3");
  const admit = createExternalApiRateLimiter();
  expect(Array.from({ length: 4 }, admit)).toEqual([true, true, true, false]);
  vi.advanceTimersByTime(499);
  expect(admit()).toBe(false);
  vi.advanceTimersByTime(1);
  expect(admit()).toBe(true);
  vi.advanceTimersByTime(10_000);
  expect(Array.from({ length: 4 }, admit)).toEqual([true, true, true, false]);
});

test("reports blocked requests in batches, including when traffic stops", () => {
  const admit = createExternalApiRateLimiter(5, 1);
  admit();
  admit();
  vi.advanceTimersByTime(1);
  admit();
  vi.advanceTimersByTime(59_998);
  expect(console.info).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(console.info).toHaveBeenCalledExactlyOnceWith(
    JSON.stringify({ event: "external_api_rate_limit", blocked: 2, windowSeconds: 60 }),
  );
  vi.advanceTimersByTime(60_000);
  expect(console.info).toHaveBeenCalledTimes(1);
  admit();
  admit();
  vi.advanceTimersByTime(60_000);
  expect(console.info).toHaveBeenLastCalledWith(
    JSON.stringify({ event: "external_api_rate_limit", blocked: 1, windowSeconds: 60 }),
  );
});

test("blocks requests before authentication, endpoint handling or audit writes", async () => {
  const handle = createExternalApiHandler(createExternalApiRateLimiter(5, 1));
  const resolve = vi.fn(async () => Response.json({}));
  function call(
    route: "/api/v1/dossiers" | "/api/v1/openapi.json",
    method = "GET",
    authorization?: string,
  ) {
    const url = new URL(route, "https://api.pitchou.example");
    const headers = authorization === undefined ? undefined : { Authorization: authorization };
    const event = {
      route: { id: route },
      request: new Request(url, { method, headers }),
      url,
      params: {},
      locals: { user: null },
    } as Parameters<Handle>[0]["event"];
    return handle({ event, resolve });
  }

  const denied = await call("/api/v1/dossiers");
  expect(denied.status).toBe(401);
  expect(recordExternalApiRequest).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ status: 401 }),
  );
  const blocked = await call("/api/v1/dossiers", "GET", `Bearer pitchou_${"a".repeat(43)}`);
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get("Retry-After")).toBe("1");
  expect(blocked.headers.get("Cache-Control")).toBe("no-store");
  expect(blocked.headers.get("X-Pitchou-Request-Id")).toMatch(/^[\da-f-]{36}$/u);
  const docs = await call("/api/v1/openapi.json", "HEAD");
  expect(docs.status).toBe(429);
  expect(await docs.text()).toBe("");
  expect(admitApiKey).not.toHaveBeenCalled();
  expect(resolve).not.toHaveBeenCalled();
  expect(recordExternalApiRequest).toHaveBeenCalledTimes(1);

  vi.advanceTimersByTime(200);
  expect((await call("/api/v1/openapi.json")).status).toBe(200);
  expect(recordExternalApiRequest).toHaveBeenLastCalledWith(
    expect.objectContaining({ endpoint: "/api/v1/openapi.json", status: 200 }),
  );
});
