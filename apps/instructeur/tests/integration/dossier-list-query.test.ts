import { afterAll, beforeAll, expect, test } from "vitest";
import {
  getDossiersListPage,
  getDossiersListIds,
  getDossiersListOptions,
} from "@pitchou/server/database/dossier/list.ts";
import { getNotificationsForUser } from "@pitchou/server/database/notification.ts";
import { getDossiersSummariesForUser } from "@pitchou/server/database/dossier/summary.ts";
import { disposableAccessDatabase } from "../helpers/disposableAccessDatabase.ts";
import { seedList } from "./dossier-list-query/fixture.ts";
import { readDossiersQuery } from "../../src/lib/components/ListDossiers/query.ts";
import { followedSearches, searches, timeZoneSearches } from "./dossier-list-query/cases.ts";

let fixture: Awaited<ReturnType<typeof disposableAccessDatabase>>;
let data: Awaited<ReturnType<typeof seedList>>;
beforeAll(async () => {
  fixture = await disposableAccessDatabase();
  data = await seedList(fixture.db);
}, 60_000);
afterAll(async () => {
  if (fixture) await fixture.close();
}, 60_000);
const ids = (indexes: number[]) => indexes.map((index) => data.dossiers[index]!.id);
/** The export reads ids in no particular order. */
const exportedIds = async (...args: Parameters<typeof getDossiersListIds>) =>
  (await getDossiersListIds(...args)).toSorted((a, b) => a - b);
const sorted = (values: number[]) => values.toSorted((a, b) => a - b);

test.each(searches)(
  "SQL page and export return the expected demandes for %s",
  async (search, indexes) => {
    const params = new URLSearchParams(search);
    const expected = ids(indexes);
    const page = await getDossiersListPage(data.user, params, "all", fixture.db);
    const number = Math.min(
      readDossiersQuery(params).page,
      Math.max(1, Math.ceil(expected.length / page.pageSize)),
    );
    expect(page).toMatchObject({ total: expected.length, scopeTotal: 35, page: number });
    expect(page.items.map(({ id }) => id)).toEqual(
      expected.slice((number - 1) * page.pageSize, number * page.pageSize),
    );
    expect(await exportedIds(data.user, params, "all", fixture.db)).toEqual(sorted(expected));
  },
);

test("page items are the user's complete dossier summaries", async () => {
  const page = await getDossiersListPage(data.user, new URLSearchParams(), "all", fixture.db);
  const summaries = new Map(
    (await getDossiersSummariesForUser(data.user, fixture.db)).map((d) => [d.id, d]),
  );
  expect(page.items).toEqual(page.items.map(({ id }) => summaries.get(id)));
});

test.each(followedSearches)(
  "followed scope uses personal follows with %s",
  async (search, indexes) => {
    const params = new URLSearchParams(search);
    const expected = ids(indexes);
    const page = await getDossiersListPage(data.user, params, "followed", fixture.db);
    expect(page.items.map(({ id }) => id)).toEqual(expected);
    expect(page.total).toBe(expected.length);
    expect(page.scopeTotal).toBe(4);
    expect(await exportedIds(data.user, params, "followed", fixture.db)).toEqual(sorted(expected));
  },
);

test("options span the scope and page payloads keep complete visible notifications and follows", async () => {
  // Known activities are listed once each by name, the « autre » catch-all last.
  const labelled = [0, 2, 4].map((index) => data.dossiers[index]!.id);
  const original = await fixture
    .db("dossier")
    .whereIn("id", labelled)
    .select("id", "main_activite");
  for (const [index, label] of [
    "Carrières",
    "Carrières de matériaux alluvionnaires",
    "Carrières",
  ].entries())
    await fixture.db("dossier").where({ id: labelled[index] }).update({ main_activite: label });
  const options = await getDossiersListOptions(data.user, "all", fixture.db);
  for (const { id, main_activite } of original)
    await fixture.db("dossier").where({ id }).update({ main_activite });
  expect(options.activites).toEqual([
    { code: "carrieres", label: "Carrières" },
    { code: "carrieres-alluvionnaires", label: "Carrières de matériaux alluvionnaires" },
    { code: "autre", label: "Autre" },
  ]);
  expect(options.assignedDepartments).toEqual(["24", "33", "47"]);
  // Only France entière shows 32, read-only, whose former Corsica code is not an official one.
  expect(options.unofficialDepartments).toEqual(["20"]);
  expect(
    (await getDossiersListOptions(data.user, "followed", fixture.db)).assignedDepartments,
  ).toEqual(options.assignedDepartments);
  expect(options.instructeurs).toEqual(["colleague@example.org", "élise@example.org"]);
  const page = await getDossiersListPage(
    data.user,
    new URLSearchParams("nouveaute=oui"),
    "all",
    fixture.db,
  );
  const ids = page.items.map((d) => d.id);
  const notifications = await getNotificationsForUser(data.user, fixture.db, ids);
  expect(page.notifications).toEqual(notifications);
  expect(page.notifications.some((n) => n.changes.some((change) => change.revisions.length))).toBe(
    true,
  );
  expect(
    page.followRelations.flatMap(([, followed]) => followed).every((id) => ids.includes(id)),
  ).toBe(true);
});

test("the page SQL limits IDs before summary hydration and retains unknown phase dates", async () => {
  const sql: string[] = [];
  const record = ({ sql: statement }: { sql: string }) => sql.push(statement);
  fixture.db.on("query", record);
  let page;
  try {
    page = await getDossiersListPage(data.user, new URLSearchParams("page=2"), "all", fixture.db);
  } finally {
    fixture.db.off("query", record);
  }
  expect(page.items).toHaveLength(10);
  expect(
    sql.some(
      (statement) =>
        statement.includes("filtered_demandes") && /limit\s+(?:\?|\$\d+)\s+offset/u.test(statement),
    ),
  ).toBe(true);
  const summarySql = sql.find((statement) => statement.includes('as "especesImpacteesCD_REF"'))!;
  expect(summarySql).toMatch(/"dossier"\."id" in \((?:\$\d+|\?)(?:, (?:\$\d+|\?)){9}\)/u);
  const unknown = await getDossiersListPage(
    data.user,
    new URLSearchParams("q=Riviere"),
    "all",
    fixture.db,
  );
  expect(unknown.items[0].phase_start_date).toBeNull();
});

test("calendar filters preserve browser timezone boundaries, DST and UTC date-only due dates", async () => {
  const dates = [
    "2025-03-29T22:59:59.999Z",
    "2025-03-29T23:00:00Z",
    "2025-03-30T21:59:59.999Z",
    "2025-03-30T22:00:00Z",
    "2025-03-31T03:59:59.999Z",
  ];
  for (const [index, date] of dates.entries()) {
    const id = data.dossiers[index + 25].id;
    await fixture
      .db("dossier")
      .where({ id })
      .update({
        name: "Timezone boundary",
        depot_date: new Date(date),
        next_due_date: index % 2 ? "2025-03-30" : "2025-03-31",
      });
    await fixture
      .db("evenement_phase_dossier")
      .insert({ dossier: id, phase: "Instruction", timestamp: new Date(date) });
    await fixture.db("action_dossier").insert({
      dossier: id,
      type: "modified",
      author_petitionnaire: true,
      data: { notification: true, notification_field: "name" },
      created_at: new Date(date),
    });
  }
  // An Onagre dossier deposits on its DDEP calendar day, whatever the browser's time zone.
  const onagre = data.dossiers[30].id;
  await fixture.db("dossier").where({ id: onagre }).update({
    name: "Timezone boundary",
    source: "onagre",
    ddep_depot_date: "2025-03-30",
  });
  for (const timeZone of Object.keys(timeZoneSearches)) {
    for (const dateField of ["deposit", "phaseStart", "lastModified", "nextDue"]) {
      const params = new URLSearchParams({
        q: "Timezone boundary",
        from: "2025-03-30",
        to: "2025-03-30",
        dateField,
        timeZone,
      });
      const expected = ids(timeZoneSearches[timeZone]![dateField]!);
      const page = await getDossiersListPage(data.user, params, "all", fixture.db);
      if (dateField === "deposit") expect(page.items.map((d) => d.id)).toContain(onagre);
      if (dateField === "nextDue" && timeZone === "UTC") {
        expect(page.items.map((d) => d.next_due_date?.toISOString())).toEqual([
          "2025-03-30T00:00:00.000Z",
          "2025-03-30T00:00:00.000Z",
        ]);
      }
      expect(
        page.items.map((d) => d.id),
        `${timeZone} ${dateField}`,
      ).toEqual(expected);
      expect(await exportedIds(data.user, params, "all", fixture.db)).toEqual(sorted(expected));
    }
  }
});
