import { expect, test, describe } from "vitest";
import { addRecentSearch } from "./dossiersSearch.ts";

describe("addRecentSearch", () => {
  test("prepends the trimmed search", () => {
    expect(addRecentSearch(["ancien"], "  photovoltaïque  ")).toEqual(["photovoltaïque", "ancien"]);
  });

  test("ignores a blank search", () => {
    expect(addRecentSearch(["ancien"], "   ")).toEqual(["ancien"]);
  });

  test("moves an existing term to the top without duplicating, case-insensitively", () => {
    expect(addRecentSearch(["carrière", "Photovoltaïque"], "photovoltaïque")).toEqual([
      "photovoltaïque",
      "carrière",
    ]);
  });

  test("caps the list at 3", () => {
    expect(addRecentSearch(["a", "b", "c"], "d")).toEqual(["d", "a", "b"]);
  });
});
