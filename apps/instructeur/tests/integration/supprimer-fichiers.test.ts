import { expect, test } from "vitest";
import { HeadObjectCommand, S3ServiceException } from "@aws-sdk/client-s3";
import { db } from "../setup/db.ts";
import { getTestS3 } from "../setup/s3.ts";
import { createFichierS3 } from "../factories/fichier.ts";
import { createDossier } from "../factories/dossier.ts";
import { deleteFichiersWithoutOtherReferences } from "@pitchou/server/database/fichier.ts";

async function s3HasKey(key: string): Promise<boolean> {
  const { client, bucket } = await getTestS3();
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch (e) {
    if (e instanceof S3ServiceException && (e.name === "NotFound" || e.name === "NoSuchKey")) {
      return false;
    }
    throw e;
  }
}

test("supprime fichier + file + objet S3 quand plus aucune référence n'existe", async () => {
  const s3 = await getTestS3();
  const fichier = await createFichierS3(db, s3, { name: "x.pdf" });

  expect(await s3HasKey(fichier.key)).toBe(true);

  const deleted = await deleteFichiersWithoutOtherReferences([fichier.id], db);
  expect(deleted).toEqual([fichier.id]);

  expect(await db("file").select("id").where({ id: fichier.id })).toHaveLength(0);
  expect(await s3HasKey(fichier.key)).toBe(false);
});

test("cleans up only the committed deletion after a nested SQL error", async () => {
  const s3 = await getTestS3();
  const deleted = await createFichierS3(db, s3);
  const restored = await createFichierS3(db, s3);

  await db.transaction(async (trx) => {
    await deleteFichiersWithoutOtherReferences([deleted.id], trx);
    await expect(
      trx.transaction(async (nested) => {
        await deleteFichiersWithoutOtherReferences([restored.id], nested);
        await nested.raw("SELECT 1 / 0");
      }),
    ).rejects.toThrow(/division by zero/u);
    expect(await s3HasKey(deleted.key)).toBe(true);
  });

  expect(await db("file").where({ id: deleted.id })).toHaveLength(0);
  expect(await db("file").where({ id: restored.id })).toHaveLength(1);
  await expect.poll(() => s3HasKey(deleted.key)).toBe(false);
  expect(await s3HasKey(restored.key)).toBe(true);
});

test("préserve un fichier encore référencé par dossier.especes_impactees", async () => {
  const s3 = await getTestS3();
  const fichier = await createFichierS3(db, s3, { name: "especes.pdf" });
  // Attach the fichier as dossier.especes_impactees.
  await createDossier(db, { especes_impactees: fichier.id });

  const deleted = await deleteFichiersWithoutOtherReferences([fichier.id], db);
  expect(deleted).toEqual([]);
  expect(await db("file").select("id").where({ id: fichier.id })).toHaveLength(1);
  expect(await s3HasKey(fichier.key)).toBe(true);
});

test("traite un mix de fichiers à supprimer et à conserver", async () => {
  const s3 = await getTestS3();
  const fichierAGarder = await createFichierS3(db, s3, { name: "keep.pdf" });
  const fichierASupprimer = await createFichierS3(db, s3, { name: "del.pdf" });
  await createDossier(db, { especes_impactees: fichierAGarder.id });

  const deleted = await deleteFichiersWithoutOtherReferences(
    [fichierAGarder.id, fichierASupprimer.id],
    db,
  );

  expect(deleted).toEqual([fichierASupprimer.id]);
  expect(await db("file").select("id").where({ id: fichierAGarder.id })).toHaveLength(1);
  expect(await db("file").select("id").where({ id: fichierASupprimer.id })).toHaveLength(0);
  expect(await s3HasKey(fichierAGarder.key)).toBe(true);
  expect(await s3HasKey(fichierASupprimer.key)).toBe(false);
});
