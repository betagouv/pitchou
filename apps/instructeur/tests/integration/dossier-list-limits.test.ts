import { afterAll, beforeAll, expect, test } from "vitest";
import { getDossiersListIds, getDossiersListPage } from "@pitchou/server/database/dossier/list.ts";
import { InvalidListParamsError } from "@pitchou/server/database/dossier/list/params.ts";
import { disposableAccessDatabase } from "../helpers/disposableAccessDatabase.ts";
import { VISIBLE } from "./dossier-list-query/cases.ts";
import { seedList } from "./dossier-list-query/fixture.ts";

let fixture: Awaited<ReturnType<typeof disposableAccessDatabase>>;
let data: Awaited<ReturnType<typeof seedList>>;
beforeAll(async () => {
  fixture = await disposableAccessDatabase();
  data = await seedList(fixture.db);
}, 60_000);
afterAll(async () => {
  if (fixture) await fixture.close();
}, 60_000);

const sorted = (values: number[]) => values.toSorted((a, b) => a - b);

test("date bounds reach the calendar's ends but impossible dates are refused", async () => {
  // 22 has no deposit date, so any bound excludes it.
  const widest = new URLSearchParams("from=0001-01-01&to=275760-09-13");
  const expected = VISIBLE.filter((index) => index !== 22).map((i) => data.dossiers[i]!.id);
  expect(sorted(await getDossiersListIds(data.user, widest, "all", fixture.db))).toEqual(
    sorted(expected),
  );
  for (const search of ["from=invalid", "to=0000-01-01", "from=2025-02-30"]) {
    const params = new URLSearchParams(search);
    await expect(getDossiersListPage(data.user, params, "all", fixture.db)).rejects.toThrow(
      InvalidListParamsError,
    );
    await expect(getDossiersListIds(data.user, params, "all", fixture.db)).rejects.toThrow(
      InvalidListParamsError,
    );
  }
});
