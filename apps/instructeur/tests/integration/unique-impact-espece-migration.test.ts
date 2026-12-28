import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import {
  down,
  up,
} from "../../../../libs/database/migrations/20261228100000_unique-impact-espece-without-file.ts";
import { disposableAccessDatabase } from "../helpers/disposableAccessDatabase.ts";

const migration = "20261228100000";
const uniqueViolation = { code: "23505", constraint: "impact_espece_unique_without_file" };
const impact = { cd_ref: "12345", classification: "oiseau", nids: 2 };

test("the migration refuses remaining duplicates without deleting them, then succeeds", async () => {
  const fixture = await disposableAccessDatabase(migration);
  const { db } = fixture;
  try {
    const [{ id }] = await db("dossier").insert({ source: "onagre" }).returning("id");
    const rows = await db("impact_espece")
      .insert(
        ["A", "B", "C"].map((onagre_activity) => ({ ...impact, dossier: id, onagre_activity })),
      )
      .returning("id");

    await expect(up(db)).rejects.toThrow(/2 duplicate rows .* remain in 1 dossiers/u);
    expect(await db("impact_espece")).toHaveLength(3);

    await db("impact_espece").whereNot({ id: rows[0].id }).delete();
    await up(db);
    await up(db);
    await expect(db("impact_espece").insert({ ...impact, dossier: id })).rejects.toMatchObject(
      uniqueViolation,
    );

    await down(db);
    await db("impact_espece").insert({ ...impact, dossier: id });
  } finally {
    await fixture.close();
  }
}, 60_000);

test("only identical impacts of one dossier without a file are refused", async () => {
  const fixture = await disposableAccessDatabase();
  const { db } = fixture;
  try {
    const [first, second] = await db("dossier")
      .insert([{ source: "onagre" }, { source: "onagre" }])
      .returning("id");
    const existing = { ...impact, dossier: first.id };
    await db("impact_espece").insert(existing);

    // The empty fields of both rows count as equal, and the Onagre label does not matter.
    await expect(
      db("impact_espece").insert({ ...existing, onagre_activity: "Other activity" }),
    ).rejects.toMatchObject(uniqueViolation);

    await db("impact_espece").insert([
      { ...existing, dossier: second.id },
      { ...existing, nids: 3 },
      { ...existing, nids: null },
      { ...existing, cd_ref: "54321" },
      { ...existing, surface_habitat_detruit: 10 },
    ]);

    const file = randomUUID();
    await db("file").insert({ id: file, name: "especes.ods", size: 1 });
    const fromFile = { ...existing, source_file: file };
    await db("impact_espece").insert([fromFile, fromFile]);
  } finally {
    await fixture.close();
  }
}, 60_000);
