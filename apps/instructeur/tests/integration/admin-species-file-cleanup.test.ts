import { expect, test } from "vitest";
import { listObjectMetadata } from "@pitchou/server/objectStorage.ts";
import { createSession } from "@pitchou/server/session.ts";
import { createDossier } from "../factories/dossier.ts";
import { createFichierS3 } from "../factories/fichier.ts";
import { adminWriteFixture } from "../helpers/admin-writes.ts";
import { admin } from "../helpers/administration.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { browserUploads, s3HasKey } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";
import { ADMIN_BASE_URL } from "../setup/integration-global.ts";
import { getTestS3 } from "../setup/s3.ts";

test("a failed replacement cleans up the new spreadsheet without waiting for unrelated file links", async () => {
  const { token, id } = await admin();
  const { dossier, species } = await adminWriteFixture(id);
  const previous = await createFichierS3(db, await getTestS3(), { name: species.name });
  await db("dossier").where({ id: dossier }).update({ especes_impactees: previous.id });
  await db.raw("ALTER TABLE dossier ADD CONSTRAINT reject_replacement CHECK (false) NOT VALID");
  try {
    await db.transaction(async (blocker) => {
      // Only a second transaction checking references would need this unrelated table.
      await blocker.raw("LOCK TABLE other_attachment IN ACCESS EXCLUSIVE MODE");
      const response = await fetchAuthenticated(
        token,
        `${ADMIN_BASE_URL}/api/dossiers/${dossier}/especes-impactees`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ file: species }),
          signal: AbortSignal.timeout(5000),
        },
      );
      expect(response.status).toBe(500);
      expect(await s3HasKey(browserUploads(id).key(species.id))).toBe(false);
      expect((await listObjectMetadata("files/")).map(({ key }) => key)).toEqual([previous.key]);
    });
    expect(await db("file").pluck("id")).toEqual([previous.id]);
    expect(await db("dossier").where({ id: dossier }).pluck("especes_impactees")).toEqual([
      previous.id,
    ]);
  } finally {
    await db.raw("ALTER TABLE dossier DROP CONSTRAINT reject_replacement");
  }
});

test.each(["PUT", "POST", "DELETE"])(
  "%s keeps another dossier's impacts and their source until the last reference is removed",
  async (method) => {
    const [user] = await db("auth_user").insert({ email: "species-admin@test.fr" }).returning("*");
    await db("auth_permission_bundle").insert({ user_id: user.id, bundle: "administrateur" });
    const token = await createSession(
      { userId: user.id, email: user.email, name: "Admin", idToken: null },
      db,
    );
    const { dossier, species } = await adminWriteFixture(user.id);
    const other = await createDossier(db, { source: "pitchou" });
    const file = await createFichierS3(db, await getTestS3());
    await db("dossier").where({ id: dossier }).update({ especes_impactees: file.id });
    await db("impact_espece").insert(
      [dossier, other.id].map((id) => ({
        dossier: id,
        source_file: file.id,
        cd_ref: "2437",
        classification: "oiseau",
      })),
    );

    const url = ADMIN_BASE_URL + "/api/dossiers/";
    const body =
      method === "PUT"
        ? { columns: { name: "Modifié" }, uploads: { speciesFile: species } }
        : { file: species };
    const response = await fetchAuthenticated(
      token,
      url + dossier + (method === "PUT" ? "" : "/especes-impactees"),
      {
        method,
        headers: { "content-type": "application/json" },
        body: method === "DELETE" ? undefined : JSON.stringify(body),
      },
    );
    expect(response.ok).toBe(true);
    expect(await db("impact_espece").where({ source_file: file.id }).pluck("dossier")).toEqual([
      other.id,
    ]);
    expect(await s3HasKey(file.key)).toBe(true);

    const deleted = await fetchAuthenticated(token, url + other.id, { method: "DELETE" });
    expect(deleted.ok).toBe(true);
    expect(await db("file").where({ id: file.id })).toHaveLength(0);
    await expect.poll(() => s3HasKey(file.key)).toBe(false);
  },
);
