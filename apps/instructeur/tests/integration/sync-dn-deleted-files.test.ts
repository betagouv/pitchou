import { randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import { deleteDossierByDSNumber } from "@pitchou/server/database/dossier.ts";
import { deleteDossiersWithPersonnesPhysiques } from "@pitchou/server/database/personne_physique.ts";
import queryGraphQL from "@pitchou/server/demarche-numerique/queryGraphQL.ts";
import type { DossierDemarcheNumerique88444 } from "@pitchou/types/demarche-numerique/Demarche88444.ts";
import schema from "../../../../data/demarche-numerique/schema-DS/derogation-especes-protegees.json" with { type: "json" };
import { synchronizeDemarcheNumerique } from "../../../../libs/worker/synchronization-ds/synchronizeDemarcheNumerique.ts";
import { createDossier, createFichierS3 } from "../factories/index.ts";
import { expectDatabaseWaiter } from "../helpers/databaseLocks.ts";
import { s3HasKey } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";
import { getTestS3 } from "../setup/s3.ts";

vi.mock("@pitchou/server/demarche-numerique/queryGraphQL.ts", () => ({ default: vi.fn() }));

const attachments = "edge_dossier__fichier_pieces_jointes_petitionnaire";

test("a full DN deletion history only removes matching DN dossiers", async () => {
  const native = await createDossier(db, { source: "pitchou", demarche_numerique_number: "1" });
  const active = await createDossier(db, { demarche_numerique_number: "65536" });
  const deleted = await createDossier(db, { demarche_numerique_number: "65535" });
  // The source filter adds one more parameter to the list of deleted numbers.
  const history = Array.from({ length: 65_535 }, (_, i) => i + 1);
  expect(await deleteDossierByDSNumber(history, db)).toEqual([deleted.id]);
  expect(await deleteDossierByDSNumber(history, db)).toEqual([]);
  expect(await db("dossier").orderBy("id").pluck("id")).toEqual([native.id, active.id]);
});

test("large cleanup lists preserve files and people still used by another dossier", async () => {
  const deleted = await createDossier(db);
  const kept = await createDossier(db);
  const file = await createFichierS3(db, await getTestS3());
  const [shared, exclusive] = await db("personne_physique")
    .insert([{ last_name: "Shared" }, { last_name: "Exclusive" }])
    .returning("id");
  await db("dossier_acteur").insert([
    { dossier: deleted.id, personne_physique: shared.id, involvement: "deposant" },
    { dossier: kept.id, personne_physique: shared.id, involvement: "deposant" },
    { dossier: deleted.id, personne_physique: exclusive.id, involvement: "mandataire" },
  ]);
  await db(attachments).insert(
    [deleted, kept].map(({ id }) => ({ dossier: id, fichier: file.id })),
  );
  await db.transaction(async (trx) => {
    // Repeat one dossier ID to exercise large dossier lists without seeding 65,536 dossiers.
    const selection = trx("dossier")
      .where("dossier.id", deleted.id)
      .crossJoin(trx.raw("generate_series(1, 65536)"));
    expect(await deleteDossiersWithPersonnesPhysiques(selection, trx)).toHaveLength(65_536);
  });
  expect(await db("dossier").pluck("id")).toEqual([kept.id]);
  expect(await db("personne_physique").pluck("id")).toEqual([shared.id]);
  expect(await db(attachments).where({ fichier: file.id }).pluck("dossier")).toEqual([kept.id]);
  expect(await s3HasKey(file.key)).toBe(true);
});

test("DN deletion cleans up only files left unused after the entire import", async () => {
  const storage = await getTestS3();
  const exclusive = await createFichierS3(db, storage);
  const shared = await createFichierS3(db, storage);
  const reused = await createFichierS3(db, storage);
  const checksum = randomUUID();
  await db("file").where({ id: reused.id }).update({ demarche_numerique_checksum: checksum });
  const deleted = await createDossier(db, { demarche_numerique_number: "101" });
  const pending = await createDossier(db, { demarche_numerique_number: "103" });
  const native = await createDossier(db, { source: "pitchou" });
  await db(attachments).insert([
    { dossier: deleted.id, fichier: reused.id },
    { dossier: deleted.id, fichier: shared.id },
    { dossier: native.id, fichier: shared.id },
  ]);
  await db("decision_administrative").insert({ dossier: deleted.id, fichier: exclusive.id });
  await db("other_attachment").insert({ dossier: pending.id, fichier: exclusive.id, type: "Note" });

  const fields = new Map(
    schema.revision.champDescriptors.map(({ label, id }) => [label, id]),
  ) as Map<keyof DossierDemarcheNumerique88444, string>;
  const label = "Diagnostic écologique";
  const file = {
    filename: reused.name,
    contentType: "application/pdf",
    checksum,
    byteSizeBigInt: String(reused.bytes.length),
    createdAt: "2026-01-01",
    url: "https://example.invalid/attachment",
  };
  const incoming = {
    id: randomUUID(),
    number: 102,
    dateDepot: "2026-01-01",
    demandeur: { nom: "Test", prenom: "Alex", email: "alex@example.test" },
    champs: [
      { id: fields.get("Le demandeur est…"), stringValue: "une personne physique" },
      { id: fields.get(label), label, files: [file] },
    ],
    messages: [],
    annotations: [],
    traitements: [],
  };
  const pageInfo = { hasNextPage: false, hasPreviousPage: false };
  vi.mocked(queryGraphQL).mockResolvedValue({
    demarche: {
      dossiers: { nodes: [incoming], pageInfo },
      deletedDossiers: { nodes: [{ number: 101 }], pageInfo },
      pendingDeletedDossiers: { nodes: [{ number: 103 }], pageInfo },
    },
  });
  await db.transaction((transaction) =>
    synchronizeDemarcheNumerique({
      transaction,
      apiToken: "test",
      demarcheNumber: 88444,
      lastModified: new Date(),
      pitchouKeyToChampDS: fields,
      pitchouKeyToAnnotationDS: new Map(),
    }),
  );

  const active = await db("dossier").where({ demarche_numerique_number: "102" }).first();
  expect(await db("dossier").whereIn("id", [deleted.id, pending.id])).toHaveLength(0);
  expect(await db(attachments).where({ dossier: active.id }).pluck("fichier")).toEqual([reused.id]);
  expect(await db(attachments).where({ dossier: native.id }).pluck("fichier")).toEqual([shared.id]);
  expect(await db("file").where({ id: exclusive.id })).toHaveLength(0);
  await expect.poll(() => s3HasKey(exclusive.key)).toBe(false);
  expect(await s3HasKey(shared.key)).toBe(true);
  expect(await s3HasKey(reused.key)).toBe(true);
});

test("DN deletion waits for an attachment being added before collecting files", async () => {
  const file = await createFichierS3(db, await getTestS3());
  const dossier = await createDossier(db, { demarche_numerique_number: "101" });
  let deletion: Promise<number[]> | undefined;
  await db.transaction(async (writer) => {
    const { rows } = await writer.raw("select pg_backend_pid() as pid");
    await writer(attachments).insert({ dossier: dossier.id, fichier: file.id });
    deletion = deleteDossierByDSNumber([101], db);
    await expectDatabaseWaiter(rows[0].pid, '%"dossier"%for update%');
  });
  expect(await deletion).toEqual([dossier.id]);
  expect(await db("file").where({ id: file.id })).toHaveLength(0);
  await expect.poll(() => s3HasKey(file.key)).toBe(false);
});

test("rolling back a DN deletion preserves the dossier's file and object", async () => {
  const file = await createFichierS3(db, await getTestS3());
  const dossier = await createDossier(db, {
    demarche_numerique_number: "101",
    especes_impactees: file.id,
  });
  const trx = await db.transaction();
  try {
    await deleteDossierByDSNumber([101], trx);
    expect(await trx("file").where({ id: file.id })).toHaveLength(0);
    expect(await s3HasKey(file.key)).toBe(true);
  } finally {
    await trx.rollback();
  }
  expect(await db("dossier").where({ id: dossier.id }).pluck("especes_impactees")).toEqual([
    file.id,
  ]);
  expect(await db("file").where({ id: file.id })).toHaveLength(1);
  expect(await s3HasKey(file.key)).toBe(true);
});
