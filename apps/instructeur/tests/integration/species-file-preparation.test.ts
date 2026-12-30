import { randomUUID } from "node:crypto";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import { expect, test } from "vitest";
import { db } from "../setup/db.ts";
import { createDossier } from "../factories/index.ts";
import { prepareDossierFiles } from "../../../../libs/worker/synchronization-ds/synchronizeDossierFiles.ts";
import { synchronizeFichiersEspecesImpacteesFromDS88444 } from "@pitchou/server/database/especes_impactees.ts";
import { findSpeciesRepairs } from "@pitchou/server/database/impact_espece/changes.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";

test("a large DN batch prepares a shared species file once and skips an imported pair", async () => {
  const stable = randomUUID() as FileId;
  const shared = randomUUID() as FileId;
  await db("file").insert(
    [stable, shared].map((id) => ({ id, size: "0", name: id, media_type: "text/plain" })),
  );
  const dossier = await createDossier(db, {
    demarche_numerique_number: "1",
    especes_impactees: stable,
  });
  await db("impact_espece").insert({
    dossier: dossier.id,
    source_file: stable,
    cd_ref: "2437",
    classification: "oiseau",
  });
  // Two parameters per pair would exceed PostgreSQL's 65,535 limit.
  const especesImpactees = new Map<number, FileId>([[1, stable]]);
  for (let i = 2; i <= 32_768; i++) especesImpactees.set(i, shared);
  const { preparedFiles } = await db.transaction((trx) =>
    prepareDossierFiles({ especesImpactees, piecesJointesPetitionnaire: new Map() }, trx),
  );
  expect([...preparedFiles.keys()]).toEqual([shared]);
});

test("large lists of DN numbers still update the matching dossier", async () => {
  const file = randomUUID() as FileId;
  await db("file").insert({ id: file, name: "species.ods", size: "1" });
  const dossier = await createDossier(db, {
    demarche_numerique_number: "65535",
    especes_impactees: file,
  });
  const files = new Map<number, null>();
  for (let i = 1; i <= 65_535; i++) files.set(i, null);
  await synchronizeFichiersEspecesImpacteesFromDS88444(
    files,
    new Map([[65_535, dossier.id as DossierId]]),
    db,
  );
  expect(await db("dossier").where({ id: dossier.id }).first("especes_impactees")).toEqual({
    especes_impactees: null,
  });
});

test("species repair detection compares large sets of old and new file IDs", async () => {
  const incoming = new Map<number, FileId>();
  const dossiers = Array.from({ length: 32_768 }, (_, i) => {
    incoming.set(i + 1, randomUUID() as FileId);
    return {
      id: (i + 1) as DossierId,
      demarche_numerique_number: String(i + 1),
      especes_impactees: randomUUID() as FileId,
    };
  });
  const metadata = { name: "species.ods", demarche_numerique_checksum: randomUUID() };
  await db("file").insert([
    { ...metadata, id: dossiers[0].especes_impactees, size: "8" },
    { ...metadata, id: incoming.get(1), size: "100" },
  ]);
  expect(await findSpeciesRepairs(dossiers, incoming, db)).toEqual(new Set([dossiers[0].id]));
});

test("preparation skips stored imports per dossier and file, retaining shared and missing imports", async () => {
  // No storage objects exist. Unprepared files return a media-type anomaly if read.
  const files = await db("file")
    .insert([
      { id: randomUUID(), size: "0", name: "stable", media_type: "text/plain" },
      { id: randomUUID(), size: "0", name: "changed", media_type: "text/plain" },
      { id: randomUUID(), size: "0", name: "shared", media_type: "text/plain" },
      { id: randomUUID(), size: "0", name: "missing", media_type: "text/plain" },
    ])
    .returning("id");
  const [stable, changed, shared, missing] = files.map(({ id }) => id as FileId);
  const dossiers: Awaited<ReturnType<typeof createDossier>>[] = [];
  for (const [number, file] of [
    [101, stable],
    [102, stable],
    [103, shared],
    [104, shared],
    [105, missing],
  ] as const) {
    dossiers.push(
      await createDossier(db, {
        demarche_numerique_number: String(number),
        especes_impactees: file,
      }),
    );
  }
  await db("impact_espece").insert(
    [stable, stable, shared].map((file, index) => ({
      dossier: dossiers[index].id,
      source_file: file,
      cd_ref: "2437",
      classification: "oiseau",
    })),
  );
  await db.transaction(async (trx) => {
    const prepared = await prepareDossierFiles(
      {
        especesImpactees: new Map([
          [101, stable],
          [102, changed],
          [103, shared],
          [104, shared],
          [105, missing],
        ]),
        piecesJointesPetitionnaire: new Map(),
      },
      trx,
    );
    expect([...prepared.preparedFiles.keys()]).toEqual([changed, shared, missing]);
    expect(prepared.especesImpactees?.get(101)).toBe(stable);
    expect(
      await synchronizeFichiersEspecesImpacteesFromDS88444(
        new Map([[101, stable]]),
        new Map([[101, dossiers[0].id as DossierId]]),
        trx,
        prepared.preparedFiles,
      ),
    ).toEqual(new Set());
  });
  expect(await db("impact_espece")).toHaveLength(3);
  expect(await db("action_dossier")).toHaveLength(0);
});

test("a synchronized species file replaces impacts that have no source file", async () => {
  const [{ id }] = await db("file")
    .insert({ id: randomUUID(), size: "0", name: "especes.ods", media_type: "text/plain" })
    .returning("id");
  const file = id as FileId;
  const dossier = await createDossier(db, { demarche_numerique_number: "201" });
  await db("impact_espece").insert({
    dossier: dossier.id,
    source_file: null,
    cd_ref: "2437",
    classification: "oiseau",
  });
  await db.transaction(async (trx) => {
    const { preparedFiles } = await prepareDossierFiles(
      { especesImpactees: new Map([[201, file]]), piecesJointesPetitionnaire: new Map() },
      trx,
    );
    await synchronizeFichiersEspecesImpacteesFromDS88444(
      new Map([[201, file]]),
      new Map([[201, dossier.id as DossierId]]),
      trx,
      preparedFiles,
    );
  });
  expect(await db("impact_espece").where({ dossier: dossier.id, source_file: null })).toEqual([]);
  expect(await db("dossier").where({ id: dossier.id }).first("especes_impactees")).toEqual({
    especes_impactees: file,
  });
});
