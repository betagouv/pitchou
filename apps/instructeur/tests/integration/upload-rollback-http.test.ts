import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { listObjectMetadata } from "@pitchou/server/objectStorage.ts";
import { createInstructeurWithDossier } from "../factories/index.ts";
import { createFichierS3 } from "../factories/fichier.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { browserUploads, readS3Body, s3HasKey } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";
import { INTEGRATION_BASE_URL } from "../setup/integration-global.ts";
import { getTestS3 } from "../setup/s3.ts";

function post(route: string, token: string, body: object) {
  return fetchAuthenticated(token, `${INTEGRATION_BASE_URL}/${route}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test.each(["attachment-autre", "avis-expert"])(
  "%s removes earlier copies when the last upload is missing",
  async (route) => {
    const { cap, dossier, id: userId } = await createInstructeurWithDossier(db);
    const uploads = browserUploads(userId, dossier.id);
    const first = await uploads.put("first", "first.pdf");
    const missing = { id: randomUUID(), name: "missing.pdf" };
    const fields =
      route === "avis-expert"
        ? { expert: "CSRPN", saisine_fichier_upload: first, avis_fichier_upload: missing }
        : {
            type: "Autre",
            files: [first, await uploads.put("second", "second.pdf"), missing],
          };

    const response = await post(route, cap, { dossier: dossier.id, ...fields });
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("missing.pdf");
    expect(await db("file")).toHaveLength(0);
    expect(await listObjectMetadata("files/")).toEqual([]);
  },
);

test("a failed decision audit removes only the replacement copy", async () => {
  const { cap, dossier, id: userId } = await createInstructeurWithDossier(db);
  const uploads = browserUploads(userId, dossier.id);
  const original = await createFichierS3(db, await getTestS3());
  const [decision] = await db("decision_administrative")
    .insert({ dossier: dossier.id, fichier: original.id })
    .returning("id");
  const upload = await uploads.put("replacement", "replacement.pdf");
  await db.raw(
    "ALTER TABLE action_dossier ADD CONSTRAINT reject_audit_test CHECK (false) NOT VALID",
  );
  try {
    const response = await post("decision-administrative", cap, {
      id: decision.id,
      dossier: dossier.id,
      number: "AP-001",
      type: "Arrêté dérogation",
      signature_date: "2026-04-15",
      obligations_end_date: "2031-04-15",
      fichier_upload: upload,
    });
    expect(response.status).toBe(500);
    expect(await s3HasKey(uploads.key(upload.id))).toBe(false);
    expect(await db("file").pluck("id")).toEqual([original.id]);
    expect(await readS3Body(original.key)).toBe(original.bytes.toString());
    expect((await listObjectMetadata("files/")).map(({ key }) => key)).toEqual([original.key]);
  } finally {
    await db.raw("ALTER TABLE action_dossier DROP CONSTRAINT reject_audit_test");
  }
});
