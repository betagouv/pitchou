import { pendingKey } from "@pitchou/server/pendingUpload.ts";
import { expect, test } from "vitest";
import { PutObjectCommand } from "@aws-sdk/client-s3";

import { db } from "../setup/db.ts";
import { getTestS3 } from "../setup/s3.ts";
import { putPendingUpload, readS3Body, s3HasKey } from "../helpers/fileStorage.ts";
import { loadPendingUploadContent } from "@pitchou/server/database/fichier_upload.ts";
import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { physicalAdminDossierRelations } from "../factories/adminDossier.ts";
import { createDossierFromAdmin } from "@pitchou/server/database/dossier_admin.ts";
import {
  deleteEspecesImpacteesFromAdmin,
  setEspecesImpacteesFromAdmin,
} from "@pitchou/server/database/dossier_admin_files.ts";

test("the fichier especes impactees can be replaced and removed from a native dossier", async () => {
  const { client, bucket } = await getTestS3();
  await createInstructeurWithCapToGroup(db);
  const { id } = await createDossierFromAdmin(
    {
      name: "Dossier espèces impactées",
      depot_date: new Date("2026-07-13"),
      phase: "Instruction",
      relations: physicalAdminDossierRelations("Martin", "Camille"),
    },
    "admin-files@pitchou.test",
    db,
  );

  const odsType = "application/vnd.oasis.opendocument.spreadsheet";
  const initial = await putPendingUpload("first", "first.ods", odsType);
  const initialBytes = await loadPendingUploadContent(initial);
  const first = await db.transaction((trx) =>
    setEspecesImpacteesFromAdmin(
      id,
      { upload: initial, bytes: initialBytes, mediaType: odsType },
      trx,
    ),
  );
  const upload = await putPendingUpload("second", "second.ods", odsType);
  const bytes = await loadPendingUploadContent(upload);
  // A retry can replace the pending object with a different file of the same size.
  const key = pendingKey(upload.id, upload.scope);
  await client.send(
    new PutObjectCommand({ Bucket: bucket, Key: key, Body: "edited", ContentType: odsType }),
  );
  const second = await db.transaction((trx) =>
    setEspecesImpacteesFromAdmin(id, { upload, bytes, mediaType: odsType }, trx),
  );
  expect(await readS3Body(`files/${second.id}`)).toBe("second");
  expect(await s3HasKey(key)).toBe(false);
  expect(await db("file").where({ id: second.id }).first()).toMatchObject({
    media_type: odsType,
    size: "6",
  });

  expect(await db("file").where({ id: first.id }).first()).toBeUndefined();
  expect(await deleteEspecesImpacteesFromAdmin(id, db)).toBe(true);
  expect(await db("file").where({ id: second.id }).first()).toBeUndefined();
  expect(await db("dossier").select("especes_impactees").where({ id }).first()).toMatchObject({
    especes_impactees: null,
  });
  expect(await deleteEspecesImpacteesFromAdmin(id, db)).toBe(false);
});
