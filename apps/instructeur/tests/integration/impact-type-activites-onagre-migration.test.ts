import { readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

import { ACTIVITES_ONAGRE_CORRECTIONS } from "../../../../libs/database/migrations/20261202120000_fix-impact-type-activites-onagre-typos.ts";
import { makeAdminKnex, makeKnex } from "../setup/db.ts";

const directory = new URL("../../../../libs/database/migrations/", import.meta.url);
const migration = "20261202120000_fix-impact-type-activites-onagre-typos.ts";
const databaseName = "pitchou_test_impact_type_activites_onagre";

test("la correction des activités Onagre s'applique, s'annule et refuse une valeur inattendue", async () => {
  const admin = makeAdminKnex();
  const db = makeKnex(databaseName);
  try {
    await admin.raw("CREATE DATABASE ??", [databaseName]);
    const names = (await readdir(directory)).filter((name) => name.endsWith(".ts")).sort();
    const config = {
      migrationSource: {
        getMigrations: async () => names.filter((name) => name <= migration),
        getMigrationName: (name: string) => name,
        getMigration: (name: string) =>
          // Vite needs this directive inside the dynamic import.
          // eslint-disable-next-line no-inline-comments
          import(/* @vite-ignore */ fileURLToPath(new URL(name, directory))),
      },
    };
    const activites = async () =>
      Object.fromEntries(
        (await db("impact_type").select("identifiant_pitchou", "activites_onagre")).map((row) => [
          row.identifiant_pitchou,
          row.activites_onagre,
        ]),
      );
    const expected = (side: "before" | "after") =>
      Object.fromEntries(
        ACTIVITES_ONAGRE_CORRECTIONS.map((correction) => [
          correction.identifiant_pitchou,
          correction[side],
        ]),
      );

    await db.migrate.latest({
      migrationSource: {
        ...config.migrationSource,
        getMigrations: async () => names.filter((name) => name < migration),
      },
    });
    const untouched = await activites();
    expect(untouched).toMatchObject(expected("before"));

    await db.migrate.up({ ...config, name: migration });
    expect(await activites()).toEqual({ ...untouched, ...expected("after") });

    await db.migrate.down(config);
    expect(await activites()).toEqual(untouched);

    // A value edited since the seed must stop the whole migration, leaving every row as it was.
    const [last] = ACTIVITES_ONAGRE_CORRECTIONS.slice(-1);
    await db("impact_type")
      .where({ identifiant_pitchou: last.identifiant_pitchou })
      .update({ activites_onagre: ["Valeur modifiée"] });
    await expect(db.migrate.up({ ...config, name: migration })).rejects.toThrow(
      last.identifiant_pitchou,
    );
    expect(await activites()).toEqual({
      ...untouched,
      [last.identifiant_pitchou]: ["Valeur modifiée"],
    });
  } finally {
    await db.destroy();
    await admin.raw("DROP DATABASE IF EXISTS ??", [databaseName]);
    await admin.destroy();
  }
}, 60_000);
