import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";
import {
  attachmentKey,
  type ExpectedFiles,
} from "@pitchou/server/database/edge_dossier__fichier_pieces_jointes_petitionnaire/candidates.ts";
import { findAttachmentChanges } from "@pitchou/server/database/edge_dossier__fichier_pieces_jointes_petitionnaire/changes.ts";
import {
  deleteFileEdges,
  insertFileEdges,
} from "@pitchou/server/database/edge_dossier__fichier_pieces_jointes_petitionnaire/edges.ts";
import { createDossier } from "../factories/dossier.ts";
import { db } from "../setup/db.ts";

const links = "edge_dossier__fichier_pieces_jointes_petitionnaire";

async function createFile(size = "1", checksum = randomUUID()) {
  const id = randomUUID() as FileId;
  await db("file").insert({ id, name: "plan.pdf", size, demarche_numerique_checksum: checksum });
  return id;
}

test("a large import records each attachment once and includes the last batch", async () => {
  const dossier = (await createDossier(db)).id as DossierId;
  const other = (await createDossier(db)).id as DossierId;
  const fichier = await createFile();
  const changed = new Set<DossierId>();
  const edges = Array.from({ length: 32_768 }, () => ({ dossier, fichier }));
  edges.push({ dossier: other, fichier });
  await db.transaction((trx) => insertFileEdges(edges, changed, trx, new Map()));
  expect(changed).toEqual(new Set([dossier, other]));
  expect(await db(links).where({ fichier }).orderBy("dossier").pluck("dossier")).toEqual([
    dossier,
    other,
  ]);
  expect(
    await db("action_dossier")
      .where({ type: "piece_jointe_importee" })
      .orderBy("dossier")
      .pluck("dossier"),
  ).toEqual([dossier, other]);
});

test("large removals preserve other links between the same dossiers and files", async () => {
  const a = (await createDossier(db)).id as DossierId;
  const b = (await createDossier(db)).id as DossierId;
  const first = await createFile();
  const second = await createFile();
  const keep = [
    { dossier: a, fichier: second },
    { dossier: b, fichier: first },
  ];
  const remove = [
    { dossier: a, fichier: first },
    { dossier: b, fichier: second },
  ];
  await db(links).insert([...keep, ...remove]);
  const edges = Array.from({ length: 32_768 }, (_, i) => remove[i % 2]);
  await deleteFileEdges(edges, db);
  expect(await db(links).select("dossier", "fichier").orderBy("dossier")).toEqual(keep);
});

test("a repaired attachment is found in large lists of dossiers and received files", async () => {
  const dossier = (await createDossier(db)).id as DossierId;
  const checksum = randomUUID();
  const old = await createFile("1", checksum);
  const replacement = await createFile("2", checksum);
  await db(links).insert({ dossier, fichier: old });
  const expected = new Map<DossierId, ExpectedFiles>();
  const description = { count: 1, keys: new Set([attachmentKey("plan.pdf", checksum)]) };
  for (let i = 0; i < 65_536; i++) expected.set((dossier + i) as DossierId, description);
  const received = Array.from({ length: 65_535 }, () => randomUUID() as FileId);
  received.push(replacement);
  const { removed, replaced, repairs } = await findAttachmentChanges(
    expected,
    new Map([[dossier, received]]),
    db,
  );
  expect(removed).toEqual([]);
  expect(replaced).toMatchObject([{ dossier, fichier: old }]);
  expect(repairs).toEqual(new Map([[dossier, new Set([replacement])]]));
});
