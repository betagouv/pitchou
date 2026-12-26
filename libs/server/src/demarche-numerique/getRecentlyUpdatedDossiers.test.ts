import { beforeEach, expect, test, vi } from "vitest";
import { getRecentlyUpdatedDossiers } from "./getRecentlyUpdatedDossiers.ts";
import queryGraphQL from "./queryGraphQL.ts";

vi.mock("./queryGraphQL.ts", () => ({ default: vi.fn() }));
const query = vi.mocked(queryGraphQL);
const load = () => getRecentlyUpdatedDossiers("test-token", 88444, new Date("2026-01-01T00:00Z"));

beforeEach(() => {
  // Bound requests even if the worker starts looping again.
  query.mockReset().mockRejectedValue(new Error("Unexpected extra page request"));
});

function page(numbers: number[], pageInfo: object) {
  const nodes = numbers.map((number) => ({ number }));
  return { demarche: { dossiers: { nodes, pageInfo } } };
}

test("fetches backwards and preserves dossier order across pages", async () => {
  query
    .mockResolvedValueOnce(page([4, 5], { hasPreviousPage: true, startCursor: "b" }))
    .mockResolvedValueOnce(page([2, 3], { hasPreviousPage: true, startCursor: "a" }))
    .mockResolvedValueOnce(page([1], { hasPreviousPage: false, startCursor: null }));

  expect(await load()).toEqual([1, 2, 3, 4, 5].map((number) => ({ number })));
  expect(query.mock.calls.map(([, , variables]) => variables.before)).toEqual([
    undefined,
    "b",
    "a",
  ]);
});

test("accepts an empty final page without a cursor", async () => {
  query.mockResolvedValueOnce(page([], { hasPreviousPage: false }));
  expect(await load()).toEqual([]);
  expect(query).toHaveBeenCalledOnce();
});

test.each([
  { hasPreviousPage: true, startCursor: null },
  { hasPreviousPage: true, startCursor: "" },
  { hasPreviousPage: true, startCursor: 42 },
  { startCursor: "missing-flag" },
])("rejects incomplete pagination %j without returning partial results", async (pageInfo) => {
  query.mockResolvedValueOnce(page([1], pageInfo));
  await expect(load()).rejects.toThrow("Pagination des dossiers modifiés invalide");
  expect(query).toHaveBeenCalledOnce();
});

test("detects a cursor cycle before requesting a page twice", async () => {
  for (const startCursor of ["a", "b", "a"]) {
    query.mockResolvedValueOnce(page([1], { hasPreviousPage: true, startCursor }));
  }
  await expect(load()).rejects.toThrow("Pagination des dossiers modifiés invalide");
  expect(query).toHaveBeenCalledTimes(3);
});
