import test from "node:test";
import assert from "node:assert/strict";
import { initialize } from "./connection.mjs";
import { databaseTestClient, databaseTestsSkipped } from "./disposable.mjs";
import { writePhase } from "./phase.mjs";

const key = "onagre-national:demandes:990101";
const record = (timestamp) => ({
  sourceKey: `${key}:phase`,
  values: { phase: "Instruction", timestamp },
});

test(
  "a phase event redated or deleted in Pitchou stays so on replay",
  { skip: databaseTestsSkipped },
  async () => {
    const c = await databaseTestClient();
    try {
      await c.begin();
      await initialize(c);
      const [{ id: dossier }] = await c
        .trx("dossier")
        .insert({ name: "Phases", source: "onagre" })
        .returning("id");
      const phases = async () =>
        (
          await c.query(
            `SELECT phase, to_char("timestamp" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day
             FROM evenement_phase_dossier WHERE dossier=$1`,
            [dossier],
          )
        ).rows;
      const created = await writePhase(c, key, record("2020-03-01T00:00:00.000Z"), dossier);
      assert.equal(created.status, "created");
      const deleted = {
        sourceKey: `${key}:phase`,
        table: "evenement_phase_dossier",
        targetId: created.targetId,
        status: "deleted",
        preserved: [],
      };

      // A date changed in Pitchou counts as a deletion of the imported event.
      await c.query(
        `UPDATE evenement_phase_dossier SET "timestamp"='2021-05-04T00:00:00Z' WHERE dossier=$1`,
        [dossier],
      );
      assert.deepEqual(
        await writePhase(c, key, record("2020-03-01T00:00:00.000Z"), dossier),
        deleted,
      );
      assert.deepEqual(await phases(), [{ phase: "Instruction", day: "2021-05-04" }]);

      // A deleted event is never recreated, even after a source correction.
      await c.query("DELETE FROM evenement_phase_dossier WHERE dossier=$1", [dossier]);
      for (const timestamp of ["2020-03-01T00:00:00.000Z", "2020-03-02T00:00:00.000Z"])
        assert.deepEqual(await writePhase(c, key, record(timestamp), dossier), deleted);
      assert.deepEqual(await phases(), []);
      await c.finish(false);
    } finally {
      await c.end();
    }
  },
);
