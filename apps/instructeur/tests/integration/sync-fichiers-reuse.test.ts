import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import type { DossierDS88444 } from "@pitchou/types/demarche-numerique/apiSchema.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import { findExistingFichiers } from "@pitchou/server/database/fichier.ts";
import { findLinkedFichiers } from "../../../../libs/worker/synchronization-ds/downloadNewFichiers/links.ts";
import { synchronizeFichiersPiecesJointesPetitionnaireFromDS88444 as synchronize } from "@pitchou/server/database/edge_dossier__fichier_pieces_jointes_petitionnaire.ts";
import {
  downloadNewFichiersEspecesImpactees,
  downloadNewFichiersMotivation,
} from "../../../../libs/worker/synchronization-ds/downloadNewFichiersByType.ts";
import { getPiecesJointesPetitionnaire88444 } from "../../../../libs/worker/synchronization-ds/synchronization-dossier-88444.ts";
import { db } from "../setup/db.ts";
import { getTestS3 } from "../setup/s3.ts";
import { createDossier } from "../factories/dossier.ts";
import { createFichierS3 } from "../factories/fichier.ts";

test("large DN lookups match whole file descriptions without repeating rows", async () => {
  const file = {
    name: 'plan, "est" {1}.pdf',
    media_type: "application/pdf",
    demarche_numerique_checksum: randomUUID(),
  };
  const other = { ...file, name: "other.pdf", demarche_numerique_checksum: randomUUID() };
  const [stored] = await db("file")
    .insert({ ...file, size: "1" })
    .returning("id");
  await db("file").insert([
    { ...other, name: file.name, size: "1" },
    { ...file, media_type: null, size: "1" },
    { ...file, demarche_numerique_checksum: null, size: "1" },
  ]);
  // Three parameters per description would exceed PostgreSQL's 65,535 limit.
  const candidates = Array.from({ length: 22_000 }, (_, i) => ({ ...other, name: String(i) }));
  const rows = await findExistingFichiers(
    [
      ...candidates,
      other,
      file,
      file,
      { ...file, media_type: null },
      { ...file, demarche_numerique_checksum: null },
    ],
    db,
  );
  expect(rows).toEqual([{ ...file, id: stored.id, size: "1" }]);
});

test("the linked DN copy can be found across a large set of dossier and file IDs", async () => {
  const file = await createFichierS3(db, await getTestS3());
  const { id } = await createDossier(db, {
    demarche_numerique_number: "101",
    especes_impactees: file.id,
  });
  await db("edge_dossier__fichier_pieces_jointes_petitionnaire").insert({
    dossier: id,
    fichier: file.id,
  });
  const numbers = Array.from({ length: 65_535 }, (_, i) => i + 1);
  const fileIds = Array.from({ length: 65_535 }, () => file.id);
  const expected = new Map([[101, new Set([file.id])]]);
  expect(await findLinkedFichiers(db, "species", numbers, fileIds)).toEqual(expected);
  expect(await findLinkedFichiers(db, "attachment", [101], fileIds)).toEqual(expected);
});

test("unchanged DN files keep the copy linked to each dossier and file type", async () => {
  const storage = await getTestS3();
  const a = await createFichierS3(db, storage);
  const b = await createFichierS3(db, storage);
  const c = await createFichierS3(db, storage);
  const checksum = randomUUID();
  await db("file")
    .whereIn("id", [a.id, b.id, c.id])
    .update({ demarche_numerique_checksum: checksum });
  const ids = new Map<number, DossierId>();
  const edges = "edge_dossier__fichier_pieces_jointes_petitionnaire";
  for (const [number, attachment, species, decision] of [
    [101, a, b, c],
    [102, b, c, a],
  ] as const) {
    const { id } = await createDossier(db, {
      demarche_numerique_number: String(number),
      especes_impactees: species.id,
    });
    ids.set(number, id as DossierId);
    await db(edges).insert({ dossier: id, fichier: attachment.id });
    await db("decision_administrative").insert({ dossier: id, fichier: decision.id });
  }

  const field = "Diagnostic écologique";
  const mapping = new Map([[field, "pj"]] as const);
  const file = {
    filename: a.name,
    contentType: "application/pdf",
    byteSizeBigInt: String(a.bytes.byteLength),
    checksum,
  };
  const source = [101, 102].map((number) => ({
    number,
    champs: [
      { id: "pj", label: field, files: [file, file] },
      { id: "species", label: "Espèces", files: [file] },
    ],
    annotations: [],
    motivationAttachment: file,
  })) as unknown as DossierDS88444[];
  const attachments = await getPiecesJointesPetitionnaire88444(source, mapping, [field], db);
  const byId = new Map([...attachments].map(([number, files]) => [ids.get(number)!, files]));
  expect(await synchronize(byId, source, ids, mapping, [field], db)).toEqual(new Set());
  expect(await db(edges).whereIn("dossier", [...ids.values()])).toHaveLength(2);
  expect(await db("action_dossier").whereIn("dossier", [...ids.values()])).toHaveLength(0);
  expect(attachments).toEqual(
    new Map([
      [101, [a.id, a.id]],
      [102, [b.id, b.id]],
    ]),
  );
  expect(await downloadNewFichiersEspecesImpactees(source, "species", db)).toEqual(
    new Map([
      [101, b.id],
      [102, c.id],
    ]),
  );
  expect(await downloadNewFichiersMotivation(source, db)).toEqual(
    new Map([
      [101, c.id],
      [102, a.id],
    ]),
  );
});
