import { TimeoutError } from "ky";
import { afterEach, expect, test, vi } from "vitest";
import queryGraphQL from "./queryGraphQL.ts";

const token = "synthetic-token";
const query = "query { demarche { number } }";
const variables = { demarcheNumber: 88444 };
const privateDetail = "Synthetic private dossier detail";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("returns successful response data and sends the authenticated query", async () => {
  const data = { demarche: { number: 88444 } };
  let requestBody: unknown;
  const fetch = vi.fn(async (request: Request) => {
    requestBody = await request.json();
    return Response.json({ data });
  });
  vi.stubGlobal("fetch", fetch);

  await expect(queryGraphQL(token, query, variables)).resolves.toEqual(data);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [[request]] = fetch.mock.calls;
  expect(request.headers.get("authorization")).toBe(`Bearer ${token}`);
  expect(requestBody).toEqual({ query, variables });
});

test.each([
  {
    kind: "HTTP error",
    respond: () => Response.json({ detail: privateDetail }, { status: 503 }),
    message: "Échec de la requête Démarches Numériques (HTTP 503).",
  },
  {
    kind: "GraphQL error",
    respond: () => Response.json({ errors: [{ message: privateDetail }], data: null }),
    message: "Démarches Numériques a renvoyé une erreur GraphQL.",
  },
  {
    kind: "timeout",
    respond: (request: Request) => {
      throw new TimeoutError(request);
    },
    message: "Délai dépassé pendant la requête Démarches Numériques.",
  },
  {
    kind: "network error",
    respond: () => {
      throw new TypeError(privateDetail);
    },
    message: "Échec de la requête Démarches Numériques.",
  },
])("reports a safe message for $kind", async ({ respond, message }) => {
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (request: Request) => respond(request));

  const failure: unknown = await queryGraphQL(token, query, variables).catch(
    (error: unknown) => error,
  );
  expect(failure).toBeInstanceOf(Error);
  expect(failure).toMatchObject({ name: "Error", message });
  for (const property of ["cause", "request", "response", "options", "data"]) {
    expect(failure).not.toHaveProperty(property);
  }
  expect(errorLog).not.toHaveBeenCalled();
});
