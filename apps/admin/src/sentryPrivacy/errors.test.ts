import * as Sentry from "@sentry/sveltekit";
import { expect, test, vi } from "vitest";
import {
  clientKey,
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

const stackFile = "/_app/immutable/chunks/source.js";

test("the error envelope preserves the route, status, class and source map references", async () => {
  const eventId = Sentry.withScope((scope) => {
    scope.setUser({ id: secret, email: `${secret}@example.invalid`, ip_address: "203.0.113.1" });
    scope.setExtra("record", { value: secret });
    scope.setTag("query", url);
    scope.setContext("account", { name: secret });
    scope.addAttachment({ filename: `${secret}.txt`, data: secret });
    Sentry.addBreadcrumb({ category: "navigation", data: { from: url, to: url } });
    return Sentry.captureEvent({
      transaction: `GET ${route}`,
      request: {
        method: "GET",
        url,
        headers: { authorization: secret },
        cookies: { session: secret },
        data: secret,
      },
      breadcrumbs: [
        { category: "console", message: secret },
        { category: "http", data: { url } },
      ],
      fingerprint: [secret],
      exception: {
        values: [
          {
            type: "TypeError",
            value: `Failed to read ${secret}`,
            mechanism: { type: "generic", handled: true, data: { target: secret } },
            stacktrace: {
              frames: [
                {
                  filename: `https://example.invalid${stackFile}?token=${secret}#${secret}`,
                  abs_path: url,
                  function: "loadDossier",
                  lineno: 12,
                  colno: 9,
                  vars: { text: secret },
                  context_line: secret,
                  pre_context: [secret],
                  post_context: [secret],
                },
              ],
            },
          },
        ],
      },
      contexts: {
        response: { status_code: 503, headers: { referer: url } },
        trace: {
          trace_id: traceId,
          span_id: spanId,
          data: sensitiveTraceData(),
          tags: { value: secret },
        },
      },
      debug_meta: {
        images: [
          {
            type: "sourcemap",
            debug_id: "d12a2c99-e25b-4bba-9802-453b837d7397",
            code_file: `https://example.invalid${stackFile}?token=${secret}`,
          },
        ],
      },
      sdkProcessingMetadata: {
        dynamicSamplingContext: {
          trace_id: traceId,
          public_key: clientKey,
          transaction: url,
          release: secret,
        },
      },
    });
  });
  const [header, item, event, ...remaining] = await readEnvelope(eventId);
  expect(item).toEqual({ type: "event" });
  expect(remaining).toEqual([]);
  expect(header.trace).toEqual({
    trace_id: traceId,
    public_key: clientKey,
    release: "offline-test",
    environment: "test",
  });
  expect(event).toMatchObject({
    transaction: `GET ${route}`,
    request: { method: "GET" },
    contexts: { response: { status_code: 503 }, trace: { trace_id: traceId, span_id: spanId } },
    exception: {
      values: [
        {
          type: "TypeError",
          value: "[redacted]",
          stacktrace: {
            frames: [{ filename: stackFile, function: "loadDossier", lineno: 12, colno: 9 }],
          },
        },
      ],
    },
    debug_meta: { images: [{ code_file: stackFile }] },
  });
  for (const key of ["user", "extra", "tags", "breadcrumbs", "fingerprint"]) {
    expect(event).not.toHaveProperty(key);
  }
});

test("an unrecognized request path never becomes an error route label", async () => {
  const eventId = Sentry.withScope((scope) => {
    scope.setTransactionName(`GET /api/dossiers/${secret}`);
    return Sentry.captureException(new TypeError(`Could not read ${secret}`));
  });
  const [, , event] = await readEnvelope(eventId);
  expect(event).not.toHaveProperty("transaction");
  expect(event.exception.values[0]).toMatchObject({ type: "TypeError", value: "[redacted]" });
});

test("the error envelope preserves the shared DSFR script path and offsets", async () => {
  const dsfrFile = "/docs/style/dsfr/dsfr.module.js";
  const origin = "https://example.invalid";
  const unknownFile = "/docs/style/other.js";
  const error = new TypeError(secret);
  error.stack = [
    `TypeError: ${secret}`,
    `    at update (${origin}${dsfrFile}?token=${secret}#${secret}:12:9)`,
    `    at run (${origin}${unknownFile}:20:4)`,
  ].join("\n");

  const [, , event] = await readEnvelope(Sentry.captureException(error));
  const frames = event.exception.values[0].stacktrace.frames;
  expect(frames).toContainEqual(
    expect.objectContaining({ filename: dsfrFile, function: "update", lineno: 12, colno: 9 }),
  );
  expect(frames.find((frame: Sentry.StackFrame) => frame.function === "run")).not.toHaveProperty(
    "filename",
  );
  expect(JSON.stringify(event)).not.toContain(origin);
  expect(JSON.stringify(event)).not.toContain(unknownFile);
});

test("the error envelope keeps adapter entry frames and debug images", async ({
  onTestFinished,
}) => {
  const handler = "app:///handler.js";
  const startFrame = `    at start (/local/${secret}/build/server/start.js:17:5)`;
  const localFile = `/local/${secret}/other.js`;
  const debugId = "d12a2c99-e25b-4bba-9802-453b837d7397";
  const startDebugId = "41b3595c-c210-4942-a422-f328af329f71";
  vi.stubGlobal("__sentry_sveltekit_output_dir", "build");
  vi.stubGlobal("_sentryDebugIds", { [`Error\n${startFrame}`]: startDebugId });
  onTestFinished(() => void vi.unstubAllGlobals());
  const eventId = Sentry.captureEvent({
    exception: {
      values: [
        {
          type: "TypeError",
          stacktrace: {
            frames: [
              ...Sentry.defaultStackParser(`Error\n${startFrame}`),
              { filename: handler, lineno: 21, colno: 7, function: "handler" },
              { filename: localFile, lineno: 22, colno: 8, function: "run" },
            ],
          },
        },
      ],
    },
    debug_meta: {
      images: [
        { type: "sourcemap", debug_id: debugId, code_file: handler },
        { type: "sourcemap", debug_id: debugId, code_file: localFile },
      ],
    },
  });
  const [, , event] = await readEnvelope(eventId);
  expect(event.exception.values[0].stacktrace.frames).toEqual([
    { filename: "app:///start.js", lineno: 17, colno: 5, function: "start", in_app: true },
    { filename: handler, lineno: 21, colno: 7, function: "handler" },
    { lineno: 22, colno: 8, function: "run" },
  ]);
  expect(event.debug_meta.images).toEqual([
    { type: "sourcemap", debug_id: debugId, code_file: handler },
    { type: "sourcemap", debug_id: startDebugId, code_file: "app:///start.js" },
  ]);
});
