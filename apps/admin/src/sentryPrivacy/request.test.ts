import * as Sentry from "@sentry/sveltekit";
import { trace } from "@sentry/sveltekit/opentelemetry-api";
import type { RequestEvent } from "@sveltejs/kit";
import type { Handle } from "@sveltejs/kit/hooks";
import { withSentryResponseStatus } from "@pitchou/common/sentryResponse.ts";
import { expect, test, vi } from "vitest";
import { readEnvelope, route, secret, url, useOfflineSentry } from "./fixtures.ts";

useOfflineSentry({ environment: "test" });

test.each([
  { method: "POST", status: 202, shortCircuit: false },
  { method: "POST", status: 403, shortCircuit: true },
  { method: "GET", status: 200, shortCircuit: false, etag: '"fixture"' },
])(
  "the SvelteKit native trace keeps the $method hook status $status",
  async ({ method, status, shortCircuit, etag }) => {
    const sentryHandle = Sentry.sentryHandle({ injectFetchProxyScript: false });
    const hookResponse = new Response(null, { status, headers: etag ? { etag } : undefined });
    const handle = withSentryResponseStatus<Parameters<Handle>[0]>(({ event, resolve }) =>
      sentryHandle({ event, resolve: shortCircuit ? async () => hookResponse : resolve }),
    );
    const resolve = vi.fn(async () => hookResponse);
    const request = new Request(url, {
      method,
      headers: {
        cookie: `session=${secret}`,
        referer: url,
        "x-private": secret,
        ...(etag && { "if-none-match": etag }),
      },
      ...(method === "POST" && { body: secret }),
    });

    const spanId = await trace
      .getTracer("sveltekit")
      .startActiveSpan(
        "sveltekit.handle.root",
        { attributes: { "http.route": route, "http.url": url, "http.method": method } },
        async (root) => {
          try {
            const event = {
              request,
              url: new URL(url),
              route: { id: route },
              locals: {},
              isSubRequest: false,
              tracing: { enabled: true, root, current: root },
            } as RequestEvent;
            const response = await handle({ event, resolve });
            expect(response.status).toBe(status);
            if (etag) {
              // Kit returns 304 for this matching ETag after the root span ends.
              expect(response.headers.get("etag")).toBe(request.headers.get("if-none-match"));
            }
            return root.spanContext().spanId;
          } finally {
            root.end();
          }
        },
      );

    expect(resolve).toHaveBeenCalledTimes(shortCircuit ? 0 : 1);
    const [, item, transaction] = await readEnvelope(spanId);
    expect(item).toEqual({ type: "transaction" });
    expect(transaction).toMatchObject({
      transaction: `${method} ${route}`,
      contexts: {
        trace: {
          span_id: spanId,
          op: "http.server",
          data: { "http.route": route, "sveltekit.handle.response.status_code": status },
        },
      },
    });
    expect(transaction.contexts.trace.data).not.toHaveProperty("http.response.status_code");
    expect(transaction.contexts).not.toHaveProperty("response");
  },
);
