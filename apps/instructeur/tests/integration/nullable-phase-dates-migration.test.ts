import { expect, test } from "vitest";
import {
  up,
  down,
} from "../../../../libs/database/migrations/20261104150000_nullable-phase-dates.ts";
import { createDossier } from "../factories/dossier.ts";
import { disposableAccessDatabase } from "../helpers/disposableAccessDatabase.ts";

test("undated phases keep one event per phase, follow write order and block the rollback", async () => {
  const fixture = await disposableAccessDatabase("20261104150000");
  const { db } = fixture;
  try {
    const dossier = await createDossier(db);
    await db("evenement_phase_dossier").insert({
      dossier: dossier.id,
      phase: "Instruction",
      timestamp: new Date("2025-01-01"),
    });
    const storage = () =>
      db("pg_class").where({ relname: "evenement_phase_dossier" }).first("relfilenode");
    const before = await storage();
    await db.transaction(up);
    // Existing events keep their storage: no table rewrite locks the phase history.
    expect(await storage()).toEqual(before);

    // The importer writes one event per statement, all in the same transaction.
    await db.transaction(async (trx) => {
      for (const phase of ["Contrôle", "Accompagnement amont"])
        await trx("evenement_phase_dossier").insert({
          dossier: dossier.id,
          phase,
          timestamp: null,
        });
    });
    const undated = await db("evenement_phase_dossier")
      .where({ dossier: dossier.id })
      .whereNull("timestamp")
      .orderBy("recorded_at")
      .select("phase");
    expect(undated.map(({ phase }) => phase)).toEqual(["Contrôle", "Accompagnement amont"]);
    const [{ distinct }] = await db("evenement_phase_dossier")
      .where({ dossier: dossier.id })
      .whereNull("timestamp")
      .countDistinct({ distinct: "recorded_at" });
    expect(Number(distinct)).toBe(2);
    await expect(
      db("evenement_phase_dossier").insert({
        dossier: dossier.id,
        phase: "Contrôle",
        timestamp: null,
      }),
    ).rejects.toThrow(/horodatage_unique/u);

    await expect(db.transaction(down)).rejects.toThrow("undated events exist");
    await db("evenement_phase_dossier").whereNull("timestamp").delete();
    await db.transaction(down);
    await expect(
      db("evenement_phase_dossier").insert({
        dossier: dossier.id,
        phase: "Contrôle",
        timestamp: null,
      }),
    ).rejects.toThrow(/null value/u);
    expect(await db.schema.hasColumn("evenement_phase_dossier", "recorded_at")).toBe(false);
    await db.transaction(up);
  } finally {
    await fixture.close();
  }
}, 60_000);
