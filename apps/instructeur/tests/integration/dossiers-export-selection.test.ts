import { fetchAuthenticated } from "../helpers/auth.ts";
import { expect, test } from "vitest";
import { readSpreadsheetRows as readRows } from "../helpers/spreadsheet.ts";
import { db } from "../setup/db.ts";
import { INTEGRATION_BASE_URL } from "../setup/integration-global.ts";
import { createInstructeurWithDossier } from "../factories/index.ts";
import { getDossiersForExport } from "@pitchou/server/database/dossier/export.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { UserId } from "@pitchou/types/permissions.ts";

async function exportSelection(cap: string, dossierIds: unknown, scope = "service") {
  return fetchAuthenticated(
    cap,
    `${INTEGRATION_BASE_URL}/dossiers/export?scope=${scope}&format=csv`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dossierIds }),
    },
  );
}

test("exports exactly the selected filtered dossiers and accepts an empty selection", async () => {
  const owner = await createInstructeurWithDossier(db, { nomGroupe: "Owner" });
  const other = await createInstructeurWithDossier(db, {
    email: "other@export.fr",
    nomGroupe: "Other",
  });
  const rows = await readRows(
    await exportSelection(owner.cap, [owner.dossier.id, other.dossier.id]),
  );
  expect(rows).toHaveLength(2);
  expect(rows[1][0]).toBe(String(owner.dossier.id));
  expect(await readRows(await exportSelection(owner.cap, []))).toHaveLength(1);
  expect(
    await readRows(await exportSelection(owner.cap, [owner.dossier.id], "followed")),
  ).toHaveLength(1);
});

test("exports a selection larger than PostgreSQL's 65,535 query parameters", async () => {
  const owner = await createInstructeurWithDossier(db);
  const unknown = Array.from({ length: 70_000 }, (_, i) => (2_000_000_000 + i) as DossierId);
  const dossiers = await getDossiersForExport(
    owner.id as UserId,
    "service",
    [...unknown, owner.dossier.id as DossierId],
    db,
  );
  expect(dossiers?.map(({ id }) => id)).toEqual([owner.dossier.id]);
});

test("national filtered exports preserve read-only restrictions", async () => {
  const owner = await createInstructeurWithDossier(db, { nomGroupe: "Owner" });
  const reader = await createInstructeurWithDossier(db, {
    email: "reader@export.fr",
    nomGroupe: "Reader",
  });
  await db("edge_personne_follows_dossier").insert({
    personne: owner.id,
    dossier: owner.dossier.id,
  });
  await db("avis_expert").insert([
    { dossier: owner.dossier.id, expert: "CNPN", saisine_date: "2026-09-01", avis: "Favorable" },
    { dossier: owner.dossier.id, expert: "Autre expert", avis: "Favorable" },
  ]);
  const rows = await readRows(await exportSelection(reader.cap, [owner.dossier.id], "france"));
  expect(rows).toHaveLength(2);
  expect(rows[1][0]).toBe(String(owner.dossier.id));
  expect(rows[1][4]).toBe("");
  expect(rows[1][15]).toBe("");
  expect(rows[1][16]).toBe("Oui CNPN");
  expect(rows[1].slice(18, 21)).toEqual(["", "", ""]);
});

test.each([null, "all", ["1"], [-1], [1.5], [2147483648]])(
  "rejects invalid dossier selections %s",
  async (selection) => {
    const owner = await createInstructeurWithDossier(db);
    expect((await exportSelection(owner.cap, selection)).status).toBe(400);
  },
);
