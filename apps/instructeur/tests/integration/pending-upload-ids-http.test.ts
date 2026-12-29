import { expect, test } from "vitest";
import { validCreation } from "../../../admin/src/lib/server/dossierValidation/creationFixture.ts";
import { createInstructeurWithDossier } from "../factories/index.ts";
import { adminWriteFixture } from "../helpers/admin-writes.ts";
import { admin } from "../helpers/administration.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { putPendingUpload, readS3Body, s3HasKey } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";
import { ADMIN_BASE_URL, INTEGRATION_BASE_URL } from "../setup/integration-global.ts";

function save(token: string, url: string, body: object, method = "POST") {
  return fetchAuthenticated(token, url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test.each(["attachment-autre", "avis-expert"])(
  "%s rejects a repeated upload before consuming any files",
  async (route) => {
    const { cap, dossier } = await createInstructeurWithDossier(db);
    const file = await putPendingUpload("original", "piece.pdf");
    const repeated = { id: file.id.toUpperCase(), name: "autre.pdf" };
    const body =
      route === "avis-expert"
        ? { expert: "CSRPN", saisine_fichier_upload: file, avis_fichier_upload: repeated }
        : { type: "Autre", files: [file, repeated] };
    const response = await save(cap, `${INTEGRATION_BASE_URL}/${route}`, {
      dossier: dossier.id,
      ...body,
    });

    expect(response.status).toBe(400);
    expect(await s3HasKey(`pending/${file.id}`)).toBe(true);
    expect(await db("file")).toHaveLength(0);
    expect(await response.text()).toContain("plusieurs fois");
  },
);

test.each(["POST", "PUT"])(
  "Admin %s checks duplicate IDs across dossier fields before registering the spreadsheet",
  async (method) => {
    const { token } = await admin();
    const { dossier, species, attachment } = await adminWriteFixture();
    const url = ADMIN_BASE_URL + "/api/dossiers" + (method === "PUT" ? `/${dossier}` : "");
    const body =
      method === "POST"
        ? {
            ...validCreation,
            uploads: {
              speciesFile: species,
              completeDossierAttachments: [attachment],
              supplementalAttachments: [attachment],
            },
          }
        : {
            columns: { name: "Modifié" },
            uploads: { speciesFile: species, attachments: [species] },
          };
    const response = await save(token, url, body, method);

    expect(response.status).toBe(400);
    expect(await s3HasKey(`pending/${species.id}`)).toBe(true);
    expect(await s3HasKey(`pending/${attachment.id}`)).toBe(true);
    expect(await response.text()).toContain("plusieurs fois");
  },
);

test("distinct uploads with the same filename and uppercase IDs are registered and cleaned up", async () => {
  const { cap, dossier } = await createInstructeurWithDossier(db);
  const first = await putPendingUpload("first", "piece.pdf");
  const second = await putPendingUpload("second", "piece.pdf");
  const response = await save(cap, INTEGRATION_BASE_URL + "/attachment-autre", {
    dossier: dossier.id,
    type: "Autre",
    files: [{ ...first, id: first.id.toUpperCase() }, second],
  });

  expect(response.status, await response.text()).toBe(200);
  const files = await db("other_attachment").where({ dossier: dossier.id }).pluck("fichier");
  expect(files).toHaveLength(2);
  expect(await Promise.all(files.map((id) => readS3Body(`files/${id}`)))).toEqual(
    expect.arrayContaining(["first", "second"]),
  );
  for (const { id } of [first, second]) expect(await s3HasKey(`pending/${id}`)).toBe(false);
});
