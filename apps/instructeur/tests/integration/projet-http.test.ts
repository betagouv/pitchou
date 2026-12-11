import { expect, test } from "vitest";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import { db } from "../setup/db.ts";
import { createInstructeurWithDossier } from "../factories/index.ts";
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
