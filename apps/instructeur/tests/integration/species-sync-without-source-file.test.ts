import { randomUUID } from "node:crypto";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";
import { expect, test } from "vitest";
import { db } from "../setup/db.ts";
import { createDossier } from "../factories/index.ts";
import { prepareDossierFiles } from "../../../../libs/worker/synchronization-ds/synchronizeDossierFiles.ts";
import { synchronizeFichiersEspecesImpacteesFromDS88444 } from "@pitchou/server/database/especes_impactees.ts";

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
