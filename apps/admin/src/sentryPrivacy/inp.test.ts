import * as Sentry from "@sentry/sveltekit";
import { expect, test } from "vitest";
import {
  envelopes,
  readEnvelope,
  route,
  secret,
  spanId,
  traceId,
  useOfflineSentry,
} from "./fixtures.ts";

useOfflineSentry({ environment: "test" });

function inpSpan() {
  return {
    description: `form > button#${secret}`,
    op: "ui.interaction.click",
    origin: "auto.http.browser.inp" as const,
    trace_id: traceId,
    span_id: spanId,
    parent_span_id: "c".repeat(16),
    segment_id: spanId,
    is_segment: true,
    start_timestamp: 100,
    timestamp: 100.12,
    measurements: { inp: { value: 120, unit: "millisecond" } },
    data: {
      transaction: route,
      release: "offline-test",
      environment: "test",
      "user_agent.original": secret,
      "client.address": "{{auto}}",
    },
  };
}

test("the standalone INP envelope keeps timing, trace linkage and configured attribution", async () => {
  const inp = inpSpan();
  await Sentry.getClient()!.sendEnvelope([
    {},
    [[{ type: "span" }, { ...inp, data: { ...inp.data, release: secret, environment: secret } }]],
  ]);

  const [, item, span] = await readEnvelope(spanId);
  expect(item).toEqual({ type: "span" });
  expect(span).toEqual({
    description: "Interaction to Next Paint",
    op: "ui.interaction.click",
    origin: "auto.http.browser.inp",
    trace_id: traceId,
    span_id: spanId,
    parent_span_id: "c".repeat(16),
    segment_id: spanId,
    is_segment: true,
    start_timestamp: 100,
    timestamp: 100.12,
    measurements: { inp: { value: 120, unit: "millisecond" } },
    data: { transaction: route, release: "offline-test", environment: "test" },
  });
});

test("omits other standalone spans, unknown routes and invalid INP measurements", async () => {
  const inp = inpSpan();
  const before = envelopes.length;
  await Sentry.getClient()!.sendEnvelope([
    {},
    [
      [{ type: "span" }, { ...inp, origin: "manual" }],
      [{ type: "span" }, { ...inp, data: { transaction: "/dossier/123" } }],
      [
        { type: "span" },
        { ...inp, measurements: { inp: { value: Infinity, unit: "millisecond" } } },
      ],
      [{ type: "span" }, { ...inp, measurements: { inp: { value: 120, unit: "second" } } }],
    ],
  ]);

  expect(envelopes).toHaveLength(before);
});
