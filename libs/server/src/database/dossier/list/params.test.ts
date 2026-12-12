import { describe, expect, it } from "vitest";
import { InvalidListParamsError, readParams } from "./params.ts";

describe("server list URL parameters", () => {
  it("keeps defaults and only applies ascending order with an explicit sort", () => {
    expect(readParams(new URLSearchParams("order=asc"))).toMatchObject({
      sort: "depositDate",
      order: "desc",
      page: 1,
      pageSize: 10,
      timeZone: "UTC",
    });
    expect(readParams(new URLSearchParams("sort=lastModified&order=asc"))).toMatchObject({
      sort: "lastModified",
      order: "asc",
    });
  });

  it("reads every known source and drops unknown ones", () => {
    expect(readParams(new URLSearchParams("")).source).toEqual([]);
    expect(
      readParams(new URLSearchParams("source=onagre&source=gunenv&source=demarche_numerique"))
        .source,
    ).toEqual(["demarche_numerique", "onagre"]);
  });

  it("normalizes accents and punctuation and deduplicates terms", () => {
    expect(readParams(new URLSearchParams({ q: "ÉTÉ, été! mot" })).terms).toEqual(["ete", "mot"]);
  });

  it("bounds the search to 20 terms and 500 characters", () => {
    const terms = Array.from({ length: 70 }, (_, i) => `mot${i}`);
    expect(readParams(new URLSearchParams({ q: terms.join(" ") })).terms).toEqual(
      terms.slice(0, 20),
    );
    expect(readParams(new URLSearchParams({ q: "a".repeat(600) })).terms).toEqual([
      "a".repeat(500),
    ]);
  });

  it.each([
    ["", "all", []],
    ["departements=all&departement=24", "all", ["24"]],
    ["departements=custom", "none", []],
    ["departements=none&departement=24", "none", ["24"]],
    ["departement=24&departement=24&departement=33", "custom", ["24", "33"]],
  ])(
    "preserves department selection sentinels for %s",
    (search, departmentSelection, departments) => {
      expect(readParams(new URLSearchParams(search))).toMatchObject({
        departmentSelection,
        departments,
      });
    },
  );

  it.each(["phase", "activite", "espece", "action", "instructeur", "departement"])(
    "accepts up to 200 distinct %s values and rejects more",
    (name) => {
      const values = (count: number) =>
        new URLSearchParams(Array.from({ length: count }, (_, i) => [name, `value${i}`]));
      expect(() => readParams(values(200))).not.toThrow();
      // Repeated values count once.
      const repeated = values(200);
      repeated.append(name, "value0");
      expect(() => readParams(repeated)).not.toThrow();
      expect(() => readParams(values(201))).toThrow(InvalidListParamsError);
    },
  );

  it.each([
    ["2025-03-30", "2025-03-30"],
    ["2024-02-29", "2024-02-29"],
    ["0001-01-01", "0001-01-01"],
    ["20255-01-01", "20255-01-01"],
    ["275760-09-13", "275760-09-13"],
  ])("reads the calendar day %s", (value, expected) => {
    const params = readParams(new URLSearchParams({ from: value, to: value }));
    expect(params).toMatchObject({ dateStart: expected, dateEnd: expected });
  });

  it.each([
    "invalid",
    "2025",
    "2025-1-01",
    "2025-02-30",
    "2025-13-01",
    "0000-01-01",
    "02025-01-01",
    "275760-09-14",
    "+275760-09-13",
    "-000001-01-01",
    "2025-01-01T00:00",
  ])("rejects the impossible date %s in either bound", (value) => {
    expect(() => readParams(new URLSearchParams({ from: value }))).toThrow(InvalidListParamsError);
    expect(() => readParams(new URLSearchParams({ to: value }))).toThrow(InvalidListParamsError);
  });

  it("rejects unsupported pagination and timezone values", () => {
    expect(
      readParams(new URLSearchParams("page=Infinity&pageSize=1000&timeZone=invalid")),
    ).toMatchObject({
      page: 1,
      pageSize: 10,
      timeZone: "UTC",
    });
    expect(
      readParams(new URLSearchParams("page=7&pageSize=100&timeZone=Europe%2FParis")),
    ).toMatchObject({
      page: 7,
      pageSize: 100,
      timeZone: "Europe/Paris",
    });
  });
});
