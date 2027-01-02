import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { listObjectMetadata } from "@pitchou/server/objectStorage.ts";
import { validCreation } from "../../../admin/src/lib/server/dossierValidation/creationFixture.ts";
import { createFichierS3 } from "../factories/fichier.ts";
import { createDossier } from "../factories/index.ts";
import { adminWriteFixture } from "../helpers/admin-writes.ts";
import { admin } from "../helpers/administration.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { browserUploads, readS3Body, s3HasKey } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";
import { ADMIN_BASE_URL } from "../setup/integration-global.ts";
import { getTestS3 } from "../setup/s3.ts";

const links = "edge_dossier__fichier_pieces_jointes_petitionnaire";

test.each(["POST", "PUT"])(
  "Admin dossier %s cleans up earlier uploads when the last attachment is missing",
  async (method) => {
    const { token, id: userId } = await admin();
    const uploads = browserUploads(userId);
    const { dossier, species, attachment } = await adminWriteFixture(userId);
    const saved = await createFichierS3(db, await getTestS3(), { name: attachment.name });
    await db(links).insert({ dossier, fichier: saved.id });
    const attachments = [attachment, { id: randomUUID(), name: "missing.pdf" }];
    const url = ADMIN_BASE_URL + "/api/dossiers" + (method === "PUT" ? `/${dossier}` : "");
    const body =
      method === "POST"
        ? {
            ...validCreation,
            uploads: { speciesFile: species, completeDossierAttachments: attachments },
          }
        : { columns: { name: "Modifié" }, uploads: { speciesFile: species, attachments } };

    await db.transaction(async (blocker) => {
      // Rolling back new copies must not wait for a scan of unrelated file references.
      await blocker.raw("LOCK TABLE other_attachment IN ACCESS EXCLUSIVE MODE");
      const response = await fetchAuthenticated(token, url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      expect(response.status).toBe(400);
      expect(await response.text()).toContain("missing.pdf");
      for (const upload of [species, attachment]) {
        expect(await s3HasKey(uploads.key(upload.id))).toBe(false);
      }
      expect((await listObjectMetadata("files/")).map(({ key }) => key)).toEqual([saved.key]);
    });
    expect(await db("file").pluck("id")).toEqual([saved.id]);
    expect(await db(links).where({ dossier }).pluck("fichier")).toEqual([saved.id]);
  },
);

test("Admin removes new copies when a deferred constraint rejects the dossier update", async () => {
  const { token, id: userId } = await admin();
  const uploads = browserUploads(userId);
  const { dossier, species, attachment } = await adminWriteFixture(userId);
  const second = await uploads.put("second", "second.pdf");
  // Both links can be written, but PostgreSQL must reject the transaction at the end.
  await db.raw(
    "ALTER TABLE ?? ADD CONSTRAINT one_link_test UNIQUE (dossier) DEFERRABLE INITIALLY DEFERRED",
    [links],
  );
  try {
    const response = await fetchAuthenticated(token, `${ADMIN_BASE_URL}/api/dossiers/${dossier}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        columns: { name: "Modifié" },
        uploads: { speciesFile: species, attachments: [attachment, second] },
      }),
    });
    expect(response.status).toBe(409);
    expect(await db("file")).toHaveLength(0);
    expect(await listObjectMetadata("files/")).toEqual([]);
  } finally {
    await db.raw("ALTER TABLE ?? DROP CONSTRAINT one_link_test", [links]);
  }
});

test("Admin keeps the existing attachment and removes the new copy if linking fails", async () => {
  const { token, id: userId } = await admin();
  const uploads = browserUploads(userId);
  const dossier = await createDossier(db, { source: "pitchou" });
  const url = `${ADMIN_BASE_URL}/api/dossiers/${dossier.id}/pieces-jointes`;
  const attach = (file: unknown) =>
    fetchAuthenticated(token, url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file }),
    });

  const saved = await attach(await uploads.put("existing", "note.pdf"));
  expect(saved.status, await saved.clone().text()).toBe(201);
  const { id } = await saved.json();
  const upload = await uploads.put("unlinked", "note.pdf");
  await db.raw("ALTER TABLE ?? ADD CONSTRAINT reject_link_test CHECK (false) NOT VALID", [links]);
  try {
    const failed = await attach(upload);
    expect(failed.status).toBe(500);
    expect(await s3HasKey(uploads.key(upload.id))).toBe(false);
    expect(await db(links).where({ dossier: dossier.id }).pluck("fichier")).toEqual([id]);
    expect(await db("file").pluck("id")).toEqual([id]);
    expect(await readS3Body(`files/${id}`)).toBe("existing");
    expect((await listObjectMetadata("files/")).map(({ key }) => key)).toEqual([`files/${id}`]);
  } finally {
    await db.raw("ALTER TABLE ?? DROP CONSTRAINT reject_link_test", [links]);
  }
});
