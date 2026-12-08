import { afterEach, expect, test, vi } from "vitest";
import { exchangeCodeAndFetchUser } from "./proconnect.ts";

const privateDetail = "Synthetic confidential diagnostic";
const tokenEndpoint = "https://proconnect.test/token";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test.each([
  {
    status: 401,
    body: privateDetail,
    message: "ProConnect token endpoint failed: 401",
  },
  {
    status: 200,
    body: privateDetail,
    message: "ProConnect returned an invalid token response",
  },
  {
    status: 200,
    body: JSON.stringify({ access_token: privateDetail }),
    message: "ProConnect returned an invalid token response",
  },
])("reports a safe error for a token response with status $status", async (testCase) => {
  vi.stubEnv("PROCONNECT_DOMAIN", "proconnect.test");
  vi.stubEnv("PROCONNECT_CLIENT_ID", "synthetic-client");
  vi.stubEnv("PROCONNECT_CLIENT_SECRET", "synthetic-secret");
  const tokenResponse = new Response(testCase.body, { status: testCase.status });
  const readText = vi.spyOn(tokenResponse, "text");
  const fetch = vi.fn(async (url: string) => {
    if (url === "https://proconnect.test/api/v2/.well-known/openid-configuration") {
      return Response.json({
        jwks_uri: "https://proconnect.test/jwks",
        token_endpoint: tokenEndpoint,
      });
    }
    expect(url).toBe(tokenEndpoint);
    return tokenResponse;
  });
  vi.stubGlobal("fetch", fetch);

  const result = await exchangeCodeAndFetchUser(
    "synthetic-code",
    "synthetic-nonce",
    "https://pitchou.test",
  ).catch((error: unknown) => error);

  expect(result).toBeInstanceOf(Error);
  expect(result).toMatchObject({ message: testCase.message });
  expect(result).not.toHaveProperty("cause");
  expect(readText).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenLastCalledWith(
    tokenEndpoint,
    expect.objectContaining({ method: "POST" }),
  );
});
