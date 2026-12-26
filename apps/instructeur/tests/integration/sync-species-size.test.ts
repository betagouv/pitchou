import { randomUUID } from "node:crypto";
import { expect, onTestFinished, test, vi } from "vitest";
import { ods } from "@pitchou/common/impact_espece/parseFichierEspecesImpactees.fixture.ts";
import { synchronizeFichiersEspecesImpacteesFromDS88444 as synchronize } from "@pitchou/server/database/especes_impactees.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { DossierDS88444 } from "@pitchou/types/demarche-numerique/apiSchema.ts";
import { downloadNewFichiersEspecesImpactees } from "../../../../libs/worker/synchronization-ds/downloadNewFichiersByType.ts";
import { prepareDossierFiles } from "../../../../libs/worker/synchronization-ds/synchronizeDossierFiles.ts";
import { createDossier, createFichierS3 } from "../factories/index.ts";
import { seedEspeceProtegeeReference } from "../factories/especeProtegeeReference.ts";
import { s3HasKey } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";
import { getTestS3 } from "../setup/s3.ts";

async function setup() {
  await seedEspeceProtegeeReference(
    [
      {
        cd_ref: "2437",
        classification: "oiseau",
        noms_scientifiques: ["Morus bassanus"],
        noms_vernaculaires: ["Fou de Bassan"],
        cd_type_statuts: ["PN"],
      },
    ],
    db,
  );
  const bytes = await ods(
    ["CD_REF", "identifiant pitchou activité", "nombre individus"],
    [["2437", "P-2-1", "11-100"]],
  );
  const file = {
    filename: "species.ods",
    contentType: "application/vnd.oasis.opendocument.spreadsheet",
    checksum: randomUUID(),
    byteSizeBigInt: String(bytes.byteLength),
    createdAt: "2026-01-01",
    url: "https://example.invalid/species",
  };
  const store = async (content: ArrayBuffer) => {
    const stored = await createFichierS3(db, await getTestS3(), {
      name: file.filename,
      mediaType: file.contentType,
      bytes: Buffer.from(content),
    });
    await db("file")
      .where({ id: stored.id })
      .update({ demarche_numerique_checksum: file.checksum });
    return stored;
  };
  const old = await store(bytes.slice(0, 8));
  const dossier = (
    await createDossier(db, {
      demarche_numerique_number: "101",
      especes_impactees: old.id,
    })
  ).id as DossierId;
  const fetch = vi.fn(async () => new Response(bytes.slice(0)));
  vi.stubGlobal("fetch", fetch);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const sync = () =>
    db.transaction(async (trx) => {
      const source = [
        {
          number: 101,
          champs: [{ id: "species", label: "Espèces", files: [file] }],
          annotations: [],
        },
      ] as unknown as DossierDS88444[];
      const especesImpactees = await downloadNewFichiersEspecesImpactees(source, "species", trx);
      const { preparedFiles } = await prepareDossierFiles(
        {
          especesImpactees,
          piecesJointesPetitionnaire: new Map(),
        },
        trx,
      );
      return synchronize(
        especesImpactees ?? new Map(),
        new Map([[101, dossier]]),
        trx,
        preparedFiles,
      );
    });
  const current = async () =>
    (await db("dossier").where({ id: dossier }).first()).especes_impactees;
  return { dossier, old, file, fetch, sync, current, store, bytes };
}

test("retries a short species download and imports the repaired spreadsheet without a petitioner revision", async () => {
  const { dossier, old, fetch, sync, current } = await setup();
  fetch.mockResolvedValueOnce(new Response(new ArrayBuffer(8)));
  expect(await sync()).toEqual(new Set());
  expect(fetch).toHaveBeenCalledOnce();
  expect(await current()).toBe(old.id);
  expect(await s3HasKey(old.key)).toBe(true);

  expect(await sync()).toEqual(new Set());
  const repaired = await current();
  expect(repaired).not.toBe(old.id);
  await expect.poll(() => s3HasKey(old.key)).toBe(false);
  expect(await sync()).toEqual(new Set());
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await db("impact_espece").where({ dossier })).toMatchObject([
    { source_file: repaired, nombre_individus: "11-100" },
  ]);
  expect(await db("action_dossier").where({ dossier })).toHaveLength(0);
});

test("reuses a complete species file and keeps the previous copy for a different dossier", async () => {
  const { dossier, old, fetch, sync, current, store, bytes } = await setup();
  const other = await createDossier(db, { especes_impactees: old.id });
  const complete = await store(bytes);
  expect(await sync()).toEqual(new Set());
  expect(await current()).toBe(complete.id);
  expect(fetch).not.toHaveBeenCalled();
  expect((await db("dossier").where({ id: other.id }).first()).especes_impactees).toBe(old.id);
  expect(await s3HasKey(old.key)).toBe(true);
  expect(await db("impact_espece").where({ dossier })).toHaveLength(1);
});

test("an unreadable repair cannot erase existing species data", async () => {
  const { dossier, old, fetch, sync, current, bytes } = await setup();
  await db("impact_espece").insert({
    dossier,
    source_file: old.id,
    classification: "oiseau",
    cd_ref: "2437",
  });
  fetch.mockResolvedValueOnce(new Response(new ArrayBuffer(bytes.byteLength)));
  expect(await sync()).toEqual(new Set());
  expect(fetch).toHaveBeenCalledOnce();
  expect(await current()).toBe(old.id);
  expect(await db("impact_espece").where({ dossier, source_file: old.id })).toHaveLength(1);
  expect(await sync()).toEqual(new Set());
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await current()).not.toBe(old.id);
  expect(await db("impact_espece").where({ dossier })).toMatchObject([
    { source_file: await current(), nombre_individus: "11-100" },
  ]);
  expect(await db("action_dossier").where({ dossier })).toHaveLength(0);
});

test("a different DN checksum still triggers a species review", async () => {
  const { dossier, file, sync } = await setup();
  file.checksum = randomUUID();
  expect(await sync()).toEqual(new Set([dossier]));
  expect(await db("action_dossier").where({ dossier })).toMatchObject([
    { type: "especes_renseignees", data: { notification: true } },
  ]);
});
