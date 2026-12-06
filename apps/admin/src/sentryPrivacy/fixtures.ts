import * as Sentry from "@sentry/sveltekit";
import { afterAll, beforeAll, expect } from "vitest";
import { sentryPrivacy } from "../sentryPrivacy.ts";

export const secret = "synthetic-private-value";
export const clientKey = "f".repeat(32);
export const route = "/api/dossiers/[dossierId]";
export const url = `https://example.invalid/api/dossiers/${secret}?code=${secret}#${secret}`;
export const traceId = "a".repeat(32);
export const spanId = "b".repeat(16);
export const envelopes: string[] = [];

export function useOfflineSentry(options: Pick<Sentry.NodeOptions, "environment">) {
  beforeAll(() => {
    Sentry.init({
      ...sentryPrivacy,
      ...options,
      dsn: `https://${clientKey}@sentry.invalid/1`,
      release: "offline-test",
      tracesSampleRate: 1,
      transport: (options: Parameters<typeof Sentry.createTransport>[0]) =>
        Sentry.createTransport(options, async ({ body }) => {
          envelopes.push(typeof body === "string" ? body : new TextDecoder().decode(body));
          return { statusCode: 200 };
        }),
    });
  });

  afterAll(async () => {
    await Sentry.close(1000);
  });
}

export async function readEnvelope(eventId: string) {
  expect(await Sentry.flush(1000)).toBe(true);
  const envelope = envelopes.find((entry) => entry.includes(eventId));
  expect(envelope).toBeDefined();
  expect(envelope).not.toContain(secret);
  return envelope!.split("\n").map((line) => JSON.parse(line));
}

export function sensitiveTraceData() {
  return {
    "url.full": url,
    "url.path": `/api/dossiers/${secret}`,
    "http.request.header.x-private": secret,
    "db.query.text": `select '${secret}'`,
  };
}
