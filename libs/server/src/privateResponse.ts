export function withPrivateCacheControl(response: Response): Response {
  if (response.headers.get("cache-control") === "no-store") return response;

  const headers = new Headers(response.headers);
  headers.set("cache-control", "private, no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
