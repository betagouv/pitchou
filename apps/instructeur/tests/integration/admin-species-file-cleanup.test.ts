import { expect, test } from "vitest";
import { createSession } from "@pitchou/server/session.ts";
import { createDossier } from "../factories/dossier.ts";
import { createFichierS3 } from "../factories/fichier.ts";
import { adminWriteFixture } from "../helpers/admin-writes.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { s3HasKey } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";
import { ADMIN_BASE_URL } from "../setup/integration-global.ts";
import { getTestS3 } from "../setup/s3.ts";

test.each(["PUT", "POST", "DELETE"])(
  "%s keeps another dossier's impacts and their source until the last reference is removed",
  async (method) => {
    const { dossier, species } = await adminWriteFixture();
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

    const [user] = await db("auth_user").insert({ email: "species-admin@test.fr" }).returning("*");
    await db("auth_permission_bundle").insert({ user_id: user.id, bundle: "administrateur" });
    const token = await createSession(
      { userId: user.id, email: user.email, name: "Admin", idToken: null },
      db,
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
