import { expect, test } from "vitest";
import { listObjectMetadata } from "@pitchou/server/objectStorage.ts";
import { createDossier } from "../factories/index.ts";
import { admin } from "../helpers/administration.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { putPendingUpload, readS3Body, s3HasKey } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";
import { ADMIN_BASE_URL } from "../setup/integration-global.ts";

const links = "edge_dossier__fichier_pieces_jointes_petitionnaire";

test("Admin keeps the existing attachment and removes the new copy if linking fails", async () => {
  const { token } = await admin();
  const dossier = await createDossier(db, { source: "pitchou" });
  const url = `${ADMIN_BASE_URL}/api/dossiers/${dossier.id}/pieces-jointes`;
  const attach = (file: unknown) =>
    fetchAuthenticated(token, url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file }),
    });

  const saved = await attach(await putPendingUpload("existing", "note.pdf"));
  expect(saved.status, await saved.clone().text()).toBe(201);
  const { id } = await saved.json();
  const upload = await putPendingUpload("unlinked", "note.pdf");
  await db.raw("ALTER TABLE ?? ADD CONSTRAINT reject_link_test CHECK (false) NOT VALID", [links]);
  try {
    const failed = await attach(upload);
    expect(failed.status).toBe(500);
    expect(await s3HasKey(`pending/${upload.id}`)).toBe(false);
    expect(await db(links).where({ dossier: dossier.id }).pluck("fichier")).toEqual([id]);
    expect(await db("file").pluck("id")).toEqual([id]);
    expect(await readS3Body(`files/${id}`)).toBe("existing");
    expect((await listObjectMetadata("files/")).map(({ key }) => key)).toEqual([`files/${id}`]);
  } finally {
    await db.raw("ALTER TABLE ?? DROP CONSTRAINT reject_link_test", [links]);
  }
});
