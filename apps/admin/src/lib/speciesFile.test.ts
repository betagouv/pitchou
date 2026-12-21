import { describe, expect, it } from "vitest";

import { speciesFileError } from "./speciesFile.ts";

describe("speciesFileError", () => {
  it("accepts up to 20 MiB", () => {
    const size = 20 * 1024 * 1024;
    expect(speciesFileError({ name: "especes.xlsx", size })).toBeNull();
    expect(speciesFileError({ name: "especes.ods", size: size + 1 })).toBeTruthy();
  });

  it("accepts supported spreadsheets, with or without a known size", () => {
    expect(speciesFileError({ name: "especes.xlsx", size: 1_024 })).toBeNull();
    expect(speciesFileError({ name: "especes.ods", size: 1_024 })).toBeNull();
    expect(speciesFileError({ name: "especes.ods" })).toBeNull();
  });

  it("rejects empty and unsupported files", () => {
    expect(speciesFileError({ name: "ods" })).toBeTruthy();
    expect(speciesFileError({ name: "xlsx" })).toBeTruthy();
    expect(speciesFileError({ name: "especes.xlsx", size: 0 })).toBeTruthy();
    expect(speciesFileError({ name: "especes.pdf", size: 1_024 })).toBeTruthy();
    expect(speciesFileError({ name: "especes.csv", size: 1_024 })).toBeTruthy();
  });
});
