import { S3Client } from "@aws-sdk/client-s3";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test("test storage overrides both inherited server and browser endpoints", async () => {
  const endpoint = "http://127.0.0.1:39100";
  vi.stubEnv("TEST_S3_ENDPOINT", endpoint);
  vi.stubEnv("AWS_ENDPOINT_URL_S3", "https://internal.example.invalid");
  vi.stubEnv("S3_PUBLIC_ENDPOINT_URL", "https://public.example.invalid");
  for (const name of ["AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "S3_BUCKET"]) {
    vi.stubEnv(name, undefined);
  }
  vi.spyOn(S3Client.prototype, "send").mockResolvedValue(undefined);
  const { initTestS3, testS3Environment } = await import("./init-test-s3.ts");
  const credentials = await initTestS3();
  expect(testS3Environment(credentials)).toMatchObject({
    AWS_ENDPOINT_URL_S3: endpoint,
    S3_PUBLIC_ENDPOINT_URL: endpoint,
  });
  expect(process.env.AWS_ENDPOINT_URL_S3).toBe(endpoint);
  expect(process.env.S3_PUBLIC_ENDPOINT_URL).toBe(endpoint);
});
