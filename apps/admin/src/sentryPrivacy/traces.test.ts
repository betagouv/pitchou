import * as Sentry from "@sentry/sveltekit";
import type { RequestEvent } from "@sveltejs/kit";
import { expect, test } from "vitest";
import {
  clientKey,
  envelopes,
  readEnvelope,
  route,
  secret,
  sensitiveTraceData,
  spanId,
  traceId,
  url,
  useOfflineSentry,
} from "./fixtures.ts";

useOfflineSentry({ environment: "test" });

test("the transaction envelope sanitizes root and child spans and incoming sampling data", async () => {
  const eventId = Sentry.captureEvent({
    type: "transaction",
    start_timestamp: 100,
    timestamp: 101,
    transaction: `POST ${route}`,
    contexts: {
      trace: {
        trace_id: traceId,
        span_id: spanId,
        op: "http.server",
        status: "ok",
        data: {
          ...sensitiveTraceData(),
          "http.route": route,
          "http.response.status_code": 201,
        },
      },
    },
    spans: [
      {
        description: `POST ${url}`,
        op: "http.client",
        trace_id: traceId,
        span_id: "c".repeat(16),
        parent_span_id: spanId,
        start_timestamp: 100,
        timestamp: 101,
        status: "ok",
        data: {
          ...sensitiveTraceData(),
          "http.method": "POST",
          "http.status_code": 200,
        },
      },
    ],
    sdkProcessingMetadata: {
      dynamicSamplingContext: {
        trace_id: traceId,
        public_key: clientKey,
        transaction: route,
        sample_rate: "0.1",
        sampled: "true",
        sample_rand: "0.01",
        environment: secret,
      },
    },
  });
  const [header, item, event] = await readEnvelope(eventId);
  expect(item).toEqual({ type: "transaction" });
  expect(header.trace).toMatchObject({
    transaction: route,
    sample_rate: "0.1",
    sampled: "true",
    sample_rand: "0.01",
    environment: "test",
  });
  expect(event).toMatchObject({
    environment: "test",
    transaction: `POST ${route}`,
    transaction_info: { source: "route" },
    contexts: {
      trace: {
        op: "http.server",
        status: "ok",
        data: { "http.route": route, "http.response.status_code": 201 },
      },
    },
    spans: [
      {
        description: "http.client",
        parent_span_id: spanId,
        status: "ok",
        data: { "http.request.method": "POST", "http.response.status_code": 200 },
      },
    ],
  });
});

test("the pageload envelope preserves only finite browser measurements with fixed units", async () => {
  const eventId = Sentry.captureEvent({
    type: "transaction",
    start_timestamp: 100,
    timestamp: 101,
    transaction: route,
    contexts: { trace: { trace_id: traceId, span_id: spanId, op: "pageload" } },
    measurements: {
      fcp: { value: 120, unit: secret },
      ttfb: { value: 45, unit: "millisecond" },
      cls: { value: 0, unit: "" },
      lcp: { value: Infinity, unit: "millisecond" },
      fp: { value: NaN, unit: "millisecond" },
      [secret]: { value: 1, unit: "millisecond" },
    },
  });

  const [, , event] = await readEnvelope(eventId);
  expect(event.measurements).toEqual({
    fcp: { value: 120, unit: "millisecond" },
    ttfb: { value: 45, unit: "millisecond" },
    cls: { value: 0, unit: "" },
  });
});

test("the navigation envelope preserves the SvelteKit routing span with a fixed description", async () => {
  const eventId = Sentry.captureEvent({
    type: "transaction",
    start_timestamp: 100,
    timestamp: 101,
    transaction: route,
    contexts: { trace: { trace_id: traceId, span_id: spanId, op: "navigation" } },
    spans: [
      {
        description: secret,
        op: "ui.sveltekit.routing",
        trace_id: traceId,
        span_id: "c".repeat(16),
        parent_span_id: spanId,
        start_timestamp: 100,
        timestamp: 101,
        data: { "sentry.sveltekit.navigation.from": url, "http.route": route },
      },
    ],
  });

  const [, , event] = await readEnvelope(eventId);
  expect(event.spans).toMatchObject([
    { op: "ui.sveltekit.routing", description: "SvelteKit Route Change", parent_span_id: spanId },
  ]);
});

test("the SvelteKit request wrapper emits a labeled trace with its response status", async () => {
  const handle = Sentry.sentryHandle({ injectFetchProxyScript: false });
  const request = new Request(url, {
    method: "POST",
    headers: { cookie: `session=${secret}`, referer: url, "x-private": secret },
    body: secret,
  });
  const event = {
    request,
    url: new URL(url),
    route: { id: route },
    locals: {},
    isSubRequest: false,
  } as RequestEvent;
  const sent = envelopes.length;
  const response = await handle({
    event,
    resolve: async () => new Response(null, { status: 202 }),
  });
  expect(response.status).toBe(202);
  expect(await Sentry.flush(1000)).toBe(true);
  const serialized = envelopes.slice(sent).find((entry) => entry.includes('"type":"transaction"'));
  expect(serialized).toBeDefined();
  expect(serialized).not.toContain(secret);
  const [, , transaction] = serialized!.split("\n").map((line) => JSON.parse(line));
  expect(transaction).toMatchObject({
    transaction: `POST ${route}`,
    contexts: {
      trace: {
        op: "http.server",
        status: "ok",
        data: { "http.route": route, "http.response.status_code": 202 },
      },
    },
  });
});
