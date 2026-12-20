import { expect, test } from "vitest";
import { testServers } from "./testServers.ts";

test("the default test origins are unchanged", () => {
  expect(testServers("integration", {})).toEqual({
    admin: { port: 32650, origin: "http://127.0.0.1:32650" },
    instructeur: { port: 32649, origin: "http://127.0.0.1:32649" },
  });
  expect(testServers("e2e", {})).toEqual({
    admin: { port: 32647, origin: "http://127.0.0.1:32647" },
    instructeur: { port: 32648, origin: "http://127.0.0.1:32648" },
  });
});

test("each suite uses its own loopback ports", () => {
  const env = {
    TEST_INTEGRATION_ADMIN_PORT: "33650",
    TEST_INTEGRATION_PORT: "33649",
    TEST_E2E_ADMIN_PORT: "33647",
    TEST_E2E_PORT: "33648",
  };
  expect(testServers("integration", env).admin.origin).toBe("http://127.0.0.1:33650");
  expect(testServers("integration", env).instructeur.origin).toBe("http://127.0.0.1:33649");
  expect(testServers("e2e", env).admin.origin).toBe("http://127.0.0.1:33647");
  expect(testServers("e2e", env).instructeur.origin).toBe("http://127.0.0.1:33648");
});

test.each(["", "0", "65536", "1234/path", "1234@other.invalid"])(
  "rejects invalid port %j",
  (value) => {
    expect(() => testServers("e2e", { TEST_E2E_PORT: value })).toThrow("TEST_E2E_PORT");
  },
);

test("rejects a shared port before starting either server", () => {
  expect(() => testServers("integration", { TEST_INTEGRATION_ADMIN_PORT: "32649" })).toThrow(
    "must be different",
  );
});
