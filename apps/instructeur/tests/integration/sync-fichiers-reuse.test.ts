import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import type { DossierDS88444 } from "@pitchou/types/demarche-numerique/apiSchema.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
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
