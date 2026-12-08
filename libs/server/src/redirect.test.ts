import { expect, test } from "vitest";
import { sanitizeInternalPath } from "./redirect.ts";

test("preserves an internal path with its query and fragment", () => {
  const path = "/dossiers/recherche?espece=L%C3%A9zard#resultats";
  expect(sanitizeInternalPath(path)).toBe(path);
});

test("normalizes an internal path with dot segments", () => {
  expect(sanitizeInternalPath("/dossiers/../parametres/api")).toBe("/parametres/api");
});

test.each([null, undefined, "", 42, "https://example.test/dossiers", "/dossiers/%zz"])(
  "falls back to the home page for an invalid return path (%s)",
  (target) => {
    expect(sanitizeInternalPath(target)).toBe("/");
  },
);
