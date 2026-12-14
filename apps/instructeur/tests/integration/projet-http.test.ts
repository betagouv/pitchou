import { expect, test } from "vitest";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import { db } from "../setup/db.ts";
import {
  createInstructeurWithDossier,
  createCapDossier,
  createPersonne,
} from "../factories/index.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { createProjetDossier } from "../helpers/projet.ts";
import { INTEGRATION_BASE_URL as base } from "../setup/integration-global.ts";

test("lists the dossiers of a project over HTTP", async () => {
  const owner = await createInstructeurWithDossier(db);
  const id = owner.dossier.id as DossierId;
  const secondId = await createProjetDossier(id, "Second procedure", owner.id as UserId, db);
  const workspace = await fetchAuthenticated(owner.cap, `${base}/dossier/${secondId}/projet`);
  expect(workspace.status).toBe(200);
  expect((await workspace.json()).dossiers.map((item: { id: number }) => item.id)).toEqual([
    id,
    secondId,
  ]);
});

test("project navigation never reveals a linked dossier outside a direct grant", async () => {
  const owner = await createInstructeurWithDossier(db);
  const first = owner.dossier.id as DossierId;
  const second = await createProjetDossier(first, "Confidential procedure", owner.id as UserId, db);
  const reader = await createPersonne(db, { email: "reader@example.org" });
  const { cap } = await createCapDossier(db, reader.codeAcces);
  await db("dossier_user_access").insert({
    dossier: first,
    user_id: reader.id,
    access_level: "read",
  });

  const workspace = await fetchAuthenticated(cap, `${base}/dossier/${first}/projet`);
  expect(workspace.status).toBe(200);
  expect((await workspace.json()).dossiers).toMatchObject([{ id: first }]);
  for (const suffix of ["", "/projet", "/commentaires", "/historique"]) {
    expect((await fetchAuthenticated(cap, `${base}/dossier/${second}${suffix}`)).status).toBe(403);
  }
});

test("offers no way to create or link dossiers over HTTP", async () => {
  const owner = await createInstructeurWithDossier(db);
  const response = await fetchAuthenticated(
    owner.cap,
    `${base}/dossier/${owner.dossier.id}/projet`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", label: "Second procedure" }),
    },
  );
  expect(response.status).toBe(405);
  expect(await db("edge_dossier__projet")).toEqual([]);
});
