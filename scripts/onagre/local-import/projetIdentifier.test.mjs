import test from "node:test";
import assert from "node:assert/strict";
import { initialize } from "./connection.mjs";
import { databaseTestClient, databaseTestsSkipped } from "./disposable.mjs";
import { projectForSample } from "./fixtures.mjs";
import { importSamples } from "./run.mjs";

const code = "2099-10-11x-00942";
const project = (codeprojet) =>
  projectForSample({
    formatVersion: 1,
    identity: {
      sourceInstance: "onagre-national",
      sourceTable: "demandes",
      sourceId: "990001",
      key: "onagre-national:demandes:990001",
    },
    proposal: {
      dossier: {
        source: "onagre",
        onagre_demande_identifier: "2099-00942-011-001",
        depot_date: null,
      },
      records: [],
    },
    source: { rows: { projet: [{ projetid: "990001", codeprojet }] } },
  });

test("the import writes the Onagre projet code", { skip: databaseTestsSkipped }, async (t) => {
  const client = await databaseTestClient();
  t.after(() => client.end());
  const run = async (codeprojet) => {
    const [demande] = await importSamples(client, [project(codeprojet)]);
    const dossier = await client.trx("dossier").where({ id: demande.dossierId }).first();
    const { status } = demande.outcomes.find(({ table }) => table === "dossier");
    return { id: dossier.id, status, identifier: dossier.onagre_projet_identifier };
  };
  // Dossiers imported before the column existed have no code in their registry entry.
  const forgetIdentifier = () =>
    client.query(
      "UPDATE onagre_import.identity SET last_fields = last_fields - 'onagre_projet_identifier' WHERE table_name='dossier'",
    );
  const scenario = (name, check) =>
    t.test(name, async () => {
      await client.begin();
      await initialize(client);
      try {
        await check();
      } finally {
        await client.finish(false);
      }
    });

  await scenario("a new dossier has its code, and a replay changes nothing", async () => {
    const created = await run(code);
    assert.deepEqual([created.status, created.identifier], ["created", code]);
    assert.deepEqual(await run(code), { ...created, status: "unchanged" });
  });

  await scenario("a dossier without a source code is refused", async () => {
    for (const missing of [undefined, null, " "])
      await assert.rejects(
        run(missing),
        /Missing Onagre projet code: onagre-national:demandes:990001/u,
      );
  });

  await scenario("a code already filled by the backfill is not a conflict", async () => {
    const { id } = await run(code);
    await forgetIdentifier();
    assert.deepEqual(await run(code), { id, status: "unchanged", identifier: code });
  });
});
