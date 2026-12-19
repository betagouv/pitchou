import { expect, test, vi } from "vitest";

test("integration fixtures use the database created by global setup", async ({
  onTestFinished,
}) => {
  vi.stubEnv("PITCHOU_TEST_DB_NAME", "outside_test_setup");
  onTestFinished(() => void vi.unstubAllEnvs());

  const { db, INTEGRATION_DB_NAME } = await import("./db.ts");
  onTestFinished(() => db.destroy());
  expect(db.client.connectionSettings.database).toBe(INTEGRATION_DB_NAME);
});
