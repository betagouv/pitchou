import { expect, test } from "vitest";
import { withPrivateCacheControl } from "./privateResponse.ts";

test("adds cache control to a redirect with immutable headers", () => {
  const response = withPrivateCacheControl(
    Response.redirect("https://example.test/auth/login", 303),
  );
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("https://example.test/auth/login");
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});

test("keeps an existing no-store response", () => {
  const response = new Response(null, { headers: { "cache-control": "no-store" } });
  expect(withPrivateCacheControl(response)).toBe(response);
});

test("preserves a partial binary response's headers and bytes", async () => {
  const headers = new Headers({
    "cache-control": "public, max-age=300",
    "content-range": "bytes 0-2/10",
    "content-type": "application/octet-stream",
  });
  headers.append("set-cookie", "a=fixture; Path=/");
  headers.append("set-cookie", "b=fixture; Path=/");
  const bytes = new Uint8Array([1, 2, 3]);
  const original = new Response(bytes, { headers, status: 206 });
  const response = withPrivateCacheControl(original);

  expect(response.status).toBe(206);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("content-range")).toBe("bytes 0-2/10");
  expect(response.headers.get("content-type")).toBe("application/octet-stream");
  expect(response.headers.getSetCookie()).toEqual(headers.getSetCookie());
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
});
