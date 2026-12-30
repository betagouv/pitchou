import { randomUUID } from "node:crypto";
import { expect, onTestFinished, test, vi } from "vitest";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { DossierDS88444 } from "@pitchou/types/demarche-numerique/apiSchema.ts";
import { getPiecesJointes } from "@pitchou/server/database/dossier/fullQueries.ts";
import { getDossierDetailForAdmin } from "@pitchou/server/database/dossier_admin_list.ts";
import { synchronizeFichiersPiecesJointesPetitionnaireFromDS88444 as synchronize } from "@pitchou/server/database/edge_dossier__fichier_pieces_jointes_petitionnaire.ts";
import { getPiecesJointesPetitionnaire88444 } from "../../../../libs/worker/synchronization-ds/synchronization-dossier-88444.ts";
import { createDossier } from "../factories/dossier.ts";
import { createFichierS3 } from "../factories/fichier.ts";
import { readS3Body, s3HasKey } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";
import { getTestS3 } from "../setup/s3.ts";

const edges = "edge_dossier__fichier_pieces_jointes_petitionnaire";
const field = "Diagnostic écologique";
const mapping = new Map([[field, "pj"]] as const);

async function setup() {
  const dossier = (await createDossier(db)).id as DossierId;
  const copy = await createFichierS3(db, await getTestS3(), { bytes: Buffer.from("sho") });
  const file = {
    filename: copy.name,
    contentType: "application/pdf",
    checksum: randomUUID(),
    byteSizeBigInt: "5",
    createdAt: "2026-01-01",
    url: "https://example.invalid/attachment",
  };
  await db("file").where({ id: copy.id }).update({ demarche_numerique_checksum: file.checksum });
  await db(edges).insert({ dossier, fichier: copy.id });
  const fetch = vi.fn(async () => new Response("short"));
  vi.stubGlobal("fetch", fetch);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const sync = async (files = [file]) => {
    const source = [
      {
        number: 101,
        champs: [{ id: "pj", label: field, files }],
        annotations: [],
      },
    ] as unknown as DossierDS88444[];
    const downloaded = await getPiecesJointesPetitionnaire88444(source, mapping, [field], db);
    return synchronize(
      new Map([[dossier, downloaded.get(101) ?? []]]),
      source,
      new Map([[101, dossier]]),
      mapping,
      [field],
      db,
    );
  };
  const linked = () => db(edges).where({ dossier }).pluck("fichier");
  return { dossier, copy, file, fetch, sync, linked };
}

test("a renamed attachment replaces the old name only after the download succeeds", async () => {
  const { dossier, copy, file, fetch, sync, linked } = await setup();
  const renamed = { ...file, filename: "renamed.pdf", byteSizeBigInt: "3" };
  fetch.mockResolvedValueOnce(new Response(null, { status: 403 }));
  expect(await sync([renamed])).toEqual(new Set());
  expect(await linked()).toEqual([copy.id]);
  expect(await s3HasKey(copy.key)).toBe(true);

  fetch.mockResolvedValueOnce(new Response("sho"));
  expect(await sync([renamed])).toEqual(new Set([dossier]));
  const pieces = await db.transaction((trx) => getPiecesJointes(dossier, trx));
  expect(pieces.map(({ name }) => name)).toEqual([renamed.filename]);
  const admin = await getDossierDetailForAdmin(dossier, db);
  expect(admin.piecesJointes.map(({ name }) => name)).toEqual([renamed.filename]);
  await expect.poll(() => s3HasKey(copy.key)).toBe(false);
  expect(await sync([renamed])).toEqual(new Set());
  expect(await db("action_dossier").where({ dossier }).orderBy("type")).toMatchObject([
    { type: "champ_modifie", data: { from: copy.name, to: null } },
    { type: "piece_jointe_importee", data: { name: renamed.filename } },
  ]);
});

test("removing one of two identical files keeps the other name and all shared links", async () => {
  const { dossier, copy, file, fetch, sync, linked } = await setup();
  const other = (await createDossier(db)).id;
  await db(edges).insert({ dossier: other, fichier: copy.id });
  const original = { ...file, byteSizeBigInt: "3" };
  const extra = { ...original, filename: "extra.pdf" };
  fetch.mockResolvedValueOnce(new Response("sho"));
  expect(await sync([original, extra])).toEqual(new Set([dossier]));
  const ids = await linked();
  expect(ids).toHaveLength(2);
  expect(ids).toContain(copy.id);

  expect(await sync([extra])).toEqual(new Set([dossier]));
  expect(await linked()).toEqual(ids.filter((id) => id !== copy.id));
  expect(await db(edges).where({ dossier: other }).pluck("fichier")).toEqual([copy.id]);
  expect(await s3HasKey(copy.key)).toBe(true);
  expect(await sync([extra])).toEqual(new Set());
  expect(fetch).toHaveBeenCalledOnce();
});

test("keeps a short cached attachment until a complete retry and repairs it without a revision", async () => {
  const { dossier, copy, fetch, sync, linked } = await setup();
  fetch.mockResolvedValueOnce(new Response("sho"));
  expect(await sync()).toEqual(new Set());
  expect(fetch).toHaveBeenCalledOnce();
  expect(await linked()).toEqual([copy.id]);
  expect(await readS3Body(copy.key)).toBe("sho");

  expect(await sync()).toEqual(new Set());
  const ids = await linked();
  expect(ids).toHaveLength(1);
  expect(await readS3Body(`files/${ids[0]}`)).toBe("short");
  await expect.poll(() => s3HasKey(copy.key)).toBe(false);
  expect(await sync()).toEqual(new Set());
  expect(await linked()).toEqual(ids);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await db("action_dossier").where({ dossier })).toHaveLength(0);
});

test("uses a full cached copy without changing the short copy linked to another dossier", async () => {
  const { dossier, copy, file, fetch, sync, linked } = await setup();
  const other = (await createDossier(db)).id;
  await db(edges).insert({ dossier: other, fichier: copy.id });
  const full = await createFichierS3(db, await getTestS3(), { bytes: Buffer.from("short") });
  await db("file").where({ id: full.id }).update({ demarche_numerique_checksum: file.checksum });
  expect(await sync([file, file])).toEqual(new Set());
  expect(await linked()).toEqual([full.id]);
  expect(await db(edges).where({ dossier: other }).pluck("fichier")).toEqual([copy.id]);
  expect(await readS3Body(copy.key)).toBe("sho");
  expect(fetch).not.toHaveBeenCalled();
  expect(await db("action_dossier").where({ dossier })).toHaveLength(0);
});

test("repeated occurrences of a short attachment yield one repaired link", async () => {
  const { dossier, file, fetch, sync, linked } = await setup();
  expect(await sync([file, file])).toEqual(new Set());
  expect(fetch).toHaveBeenCalledOnce();
  expect(await linked()).toHaveLength(1);
  expect(await db("action_dossier").where({ dossier })).toHaveLength(0);
});

test("uses the second DN URL when the first copy fails and still counts both occurrences", async () => {
  const { dossier, file, fetch, sync, linked } = await setup();
  const previous = await createFichierS3(db, await getTestS3(), { name: "previous.pdf" });
  await db(edges).insert({ dossier, fichier: previous.id });
  fetch.mockResolvedValueOnce(new Response(null, { status: 403 }));
  expect(await sync([file, { ...file, url: "https://example.invalid/another" }])).toEqual(
    new Set([dossier]),
  );
  expect(fetch).toHaveBeenCalledTimes(2);
  const ids = await linked();
  expect(ids).toHaveLength(1);
  expect(await readS3Body(`files/${ids[0]}`)).toBe("short");
  expect(await db("action_dossier").where({ dossier })).toMatchObject([
    { type: "champ_modifie", data: { from: previous.name, to: null } },
  ]);
});

test("a different file with the same checksum cannot replace a failed download", async () => {
  const { dossier, copy, file, fetch, sync, linked } = await setup();
  const extra = { ...file, filename: "extra.pdf", url: "https://example.invalid/extra" };
  fetch.mockResolvedValueOnce(new Response("sho"));
  expect(await sync([file, extra])).toEqual(new Set([dossier]));
  expect(await linked()).toContain(copy.id);
  expect(await sync([file, extra])).toEqual(new Set());
  expect(await linked()).not.toContain(copy.id);
  const actions = await db("action_dossier").where({ dossier });
  expect(actions).toMatchObject([
    { type: "piece_jointe_importee", data: { name: extra.filename } },
  ]);
});
