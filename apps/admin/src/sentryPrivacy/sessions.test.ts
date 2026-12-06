import * as Sentry from "@sentry/sveltekit";
import { expect, test } from "vitest";
import { envelopes, secret, useOfflineSentry } from "./fixtures.ts";

useOfflineSentry({ environment: "test" });

test("Sentry session health retains counts without a user identifier, IP or user agent", async () => {
  const sent = envelopes.length;
  Sentry.withScope(() => {
    Sentry.startSession({
      user: { id: secret, email: `${secret}@example.invalid` },
      ipAddress: "203.0.113.17",
      userAgent: secret,
    });
    Sentry.captureSession(true);
  });
  expect(await Sentry.flush(1000)).toBe(true);
  const serialized = envelopes.slice(sent).find((entry) => entry.includes('"type":"session"'));
  expect(serialized).toBeDefined();
  expect(serialized).not.toContain(secret);
  expect(serialized).not.toContain("203.0.113.17");
  const [, , session] = serialized!.split("\n").map((line) => JSON.parse(line));
  expect(session).toMatchObject({
    status: "exited",
    errors: 0,
    attrs: { release: "offline-test", environment: "test" },
  });
  expect(session).not.toHaveProperty("did");
  expect(session.attrs).not.toHaveProperty("user_agent");
});
