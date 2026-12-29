import test from "node:test";
import assert from "node:assert/strict";
import { initialize } from "./connection.mjs";
import { databaseTestClient, databaseTestsSkipped } from "./disposable.mjs";
import { projectForSample } from "./fixtures.mjs";
import { importSamples } from "./run.mjs";
import { serviceCoordinateurDau } from "./serviceGroups.mjs";

const services = [
  { servicesid: "73", nomservice: "DDT 38" },
  { servicesid: "108", nomservice: "DDT 73" },
];
const sample = (servicecoordinateurdauid, identity = {}) => ({
  formatVersion: 1,
  identity: {
    sourceInstance: "onagre-national",
    sourceTable: "demandes",
    sourceId: "990001",
    key: "onagre-national:demandes:990001",
    ...identity,
  },
  proposal: {
    dossier: {
      source: "onagre",
      onagre_demande_identifier: "2099-00942-011-001",
      depot_date: null,
    },
    records: [],
  },
  source: {
    rows: {
      projet: [{ projetid: "990001", codeprojet: "2099-10-11x-00942" }],
      demandes: [
        { demandesid: "990002", servicecoordinateurdauid: "73" },
        { demandesid: "990001", servicecoordinateurdauid },
      ],
      services,
    },
  },
});

test("the DAU service is named from the demande's own row", () => {
  assert.equal(serviceCoordinateurDau(sample("108")), "DDT 73");
});

test("a demande without a DAU service has none", () => {
  for (const missing of [undefined, null, ""])
    assert.equal(serviceCoordinateurDau(sample(missing)), null);
});

test("an initial demande does not take the service of a demande with the same ID", () => {
  assert.equal(serviceCoordinateurDau(sample("108", { sourceTable: "projet" })), null);
});

test("a DAU service without a name in the source rows is refused", () => {
  assert.throws(
    () => serviceCoordinateurDau(sample("999")),
    /Onagre DAU service 999 has no name in the source rows: onagre-national:demandes:990001/u,
  );
});

test("the import writes the DAU service", { skip: databaseTestsSkipped }, async (t) => {
  const client = await databaseTestClient();
  t.after(() => client.end());
  const run = async (servicesid) => {
    const [demande] = await importSamples(client, [projectForSample(sample(servicesid))]);
    const dossier = await client.trx("dossier").where({ id: demande.dossierId }).first();
    const { status } = demande.outcomes.find(({ table }) => table === "dossier");
    return { id: dossier.id, status, service: dossier.service_coordinateur_dau };
  };
  // Reproduces a dossier imported before the column existed.
  const forgetService = async (id, service) => {
    await client.query(
      "UPDATE onagre_import.identity SET last_fields = last_fields - 'service_coordinateur_dau' WHERE table_name='dossier'",
    );
    await client.trx("dossier").where({ id }).update({ service_coordinateur_dau: service });
  };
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

  await scenario("a new dossier has its service, and a replay changes nothing", async () => {
    const created = await run("108");
    assert.deepEqual([created.status, created.service], ["created", "DDT 73"]);
    assert.deepEqual(await run("108"), { ...created, status: "unchanged" });
  });

  await scenario("a dossier without a service keeps the field empty", async () => {
    assert.equal((await run(null)).service, null);
  });

  await scenario("a replay fills a dossier imported before the column existed", async () => {
    const { id } = await run("108");
    await forgetService(id, null);
    assert.deepEqual(await run("108"), { id, status: "updated", service: "DDT 73" });
  });

  await scenario("the same name set by a separate script is not a conflict", async () => {
    const { id } = await run("108");
    await forgetService(id, "DDT 73");
    assert.deepEqual(await run("108"), { id, status: "unchanged", service: "DDT 73" });
  });

  await scenario("a different name set since is a conflict", async () => {
    const { id } = await run("108");
    await forgetService(id, "DDT de la Savoie");
    await assert.rejects(run("108"), /Conflict for .*: service_coordinateur_dau/u);
  });
});
