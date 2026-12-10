import { expect, test } from "vitest";

import { toggleQuickFilter, WITHOUT_INSTRUCTEUR } from "./listModel.ts";
import { makeQuery } from "./testHelpers.ts";

test.each([
  ["withoutInstructeur", { instructeur: ["colleague@example.org", WITHOUT_INSTRUCTEUR] }],
  ["enjeu", { enjeu: true }],
  ["actionInstructeur", { actionInstructeur: true }],
  ["nouveaute", { nouveaute: "oui" }],
] as const)("toggles %s without mutating the applied query", (key, changes) => {
  const query = makeQuery({ text: "marais", page: 3, instructeur: ["colleague@example.org"] });
  const original = structuredClone(query);
  const active = toggleQuickFilter(query, key);
  expect(active).toEqual({ ...original, ...changes, page: 1 });
  expect(toggleQuickFilter(active, key)).toEqual({ ...original, page: 1 });
  expect(query).toEqual(original);
});
