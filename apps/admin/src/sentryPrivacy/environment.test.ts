import * as Sentry from "@sentry/sveltekit";
import { describe, expect, test } from "vitest";
import { envelopes, readEnvelope, route, secret, useOfflineSentry } from "./fixtures.ts";

describe.each([
  { name: "unset", options: {} },
  { name: "empty", options: { environment: "" } },
])("the environment option is $name", ({ options }) => {
  useOfflineSentry(options);

  test("a generated error uses the SDK default environment", async () => {
    const [header, item, event] = await readEnvelope(Sentry.captureException(new Error(secret)));
    expect(item).toEqual({ type: "event" });
    expect(event.environment).toBe("production");
    expect(header.trace.environment).toBe("production");
  });

  test("a generated transaction uses the SDK default environment", async () => {
    const sent = envelopes.length;
    Sentry.startSpan({ name: route, op: "http.server" }, () => {});
    expect(await Sentry.flush(1000)).toBe(true);
    const serialized = envelopes
      .slice(sent)
      .find((entry) => entry.includes('"type":"transaction"'));
    expect(serialized).toBeDefined();
    const [header, , event] = serialized!.split("\n").map((line) => JSON.parse(line));
    expect(event.environment).toBe("production");
    expect(header.trace.environment).toBe("production");
  });
});
