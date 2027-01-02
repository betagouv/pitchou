import { randomUUID } from "node:crypto";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getTestS3 } from "../setup/s3.ts";
import { expect, test } from "vitest";
import {
  attachDossierToGroupe,
  createDossier,
  createInstructeurWithDossier,
} from "../factories/index.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { admin } from "../helpers/administration.ts";
import { db } from "../setup/db.ts";
import { ADMIN_BASE_URL, INTEGRATION_BASE_URL } from "../setup/integration-global.ts";

function post(token: string, url: string, body: object) {
  return fetchAuthenticated(token, url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function upload(token: string, dossier?: number) {
  const endpoint = dossier
    ? INTEGRATION_BASE_URL + "/fichier/upload-url"
    : ADMIN_BASE_URL + "/api/fichiers/upload-url";
  const signed = await post(token, endpoint, { dossier, files: [{ size: 4 }] });
  expect(signed.status).toBe(200);
  const [{ id, url }] = await signed.json();
  const response = await fetch(url, { method: "PUT", body: "test" });
  expect(response.status).toBe(200);
  return { id, name: "test.pdf" };
}

test("only the issuing instructeur can attach the pending file to the original dossier", async () => {
  const owner = await createInstructeurWithDossier(db);
  const colleague = await createInstructeurWithDossier(db, { nomGroupe: "Other group" });
  const other = await createDossier(db);
  await attachDossierToGroupe(db, owner.dossier.id, colleague.groupeId);
  await attachDossierToGroupe(db, other.id, owner.groupeId);
  const file = await upload(owner.cap, owner.dossier.id);
  const attach = (token: string, dossier: number) =>
    post(token, INTEGRATION_BASE_URL + "/attachment-autre", {
      dossier,
      type: "Autre",
      files: [file],
    });
  expect((await attach(colleague.cap, owner.dossier.id)).status).toBe(400);
  expect((await attach(owner.cap, other.id)).status).toBe(400);
  expect(await db("file")).toHaveLength(0);
  expect((await attach(owner.cap, owner.dossier.id)).status).toBe(200);
});

test("Admin uploads are private to the issuing administrator and application", async () => {
  const owner = await createInstructeurWithDossier(db);
  await db("auth_permission_bundle").insert({ user_id: owner.id, bundle: "administrateur" });
  const colleague = await admin();
  const dossier = await createDossier(db, { source: "pitchou" });
  const endpoint = ADMIN_BASE_URL + "/api/dossiers/" + dossier.id + "/pieces-jointes";
  const file = await upload(owner.cap);
  expect((await post(colleague.token, endpoint, { file })).status).toBe(400);
  const response = await post(owner.cap, INTEGRATION_BASE_URL + "/attachment-autre", {
    dossier: owner.dossier.id,
    type: "Autre",
    files: [file],
  });
  expect(response.status).toBe(400);
  expect(await db("file")).toHaveLength(0);
  expect((await post(owner.cap, endpoint, { file })).status).toBe(201);
});

test("legacy pending files without a verified owner cannot be registered", async () => {
  const { cap, dossier } = await createInstructeurWithDossier(db);
  const { client, bucket } = await getTestS3();
  const id = randomUUID();
  await client.send(new PutObjectCommand({ Bucket: bucket, Key: "pending/" + id, Body: "legacy" }));
  const response = await post(cap, INTEGRATION_BASE_URL + "/attachment-autre", {
    dossier: dossier.id,
    type: "Autre",
    files: [{ id, name: "test.pdf" }],
  });
  expect(response.status).toBe(400);
  expect(await db("file")).toHaveLength(0);
});
