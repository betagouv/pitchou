import type { UserId } from "@pitchou/types/permissions.ts";
import { expect, test } from "vitest";
import { directDatabaseConnection as db } from "@pitchou/server/database.ts";
import { getDossierWorkspace } from "@pitchou/server/database/projet.ts";
import { createProjetDossier, linkToProjet } from "../helpers/projet.ts";
import { dossiersAccessibleToUser } from "@pitchou/server/database/dossier/access.ts";
import { dossierAccessSql } from "@pitchou/server/dossierRouting/access.ts";
import { createInstructeurWithDossier, createPersonne } from "../factories/index.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

test("two demandes matching the same department keep separate phases and decisions", async () => {
  const actor = await createInstructeurWithDossier(db);
  const firstId = actor.dossier.id as DossierId;
  await db("evenement_phase_dossier").insert({
    dossier: firstId,
    phase: "Contrôle",
    timestamp: new Date(),
  });
  await db("decision_administrative").insert({ dossier: firstId, number: "Original" });
  const secondId = await createProjetDossier(firstId, "Deuxième demande", actor.id as UserId, db);
  const workspace = await getDossierWorkspace(secondId, actor.id as UserId);
  expect(workspace?.dossiers).toMatchObject([
    { id: firstId, phase: "Contrôle" },
    { id: secondId, phase: "Accompagnement amont" },
  ]);
  expect(await db("decision_administrative").where({ dossier: secondId })).toEqual([]);
  expect(
    (await dossiersAccessibleToUser([firstId, secondId], actor.id as UserId)).get(secondId),
  ).toBe("complet");
  const { rows } = await db.raw(
    `SELECT ${dossierAccessSql("d.id", "u.id")} as access FROM dossier d CROSS JOIN auth_user u WHERE d.id = ? AND u.id = ?`,
    [secondId, actor.id as UserId],
  );
  expect(rows[0].access).toBe("complet");
});

test("restricted readers cannot join someone else's demande", async () => {
  const owner = await createInstructeurWithDossier(db, {
    email: "owner@example.test",
    nomGroupe: "Owner",
  });
  const other = await createInstructeurWithDossier(db, {
    email: "other@example.test",
    nomGroupe: "Other",
  });
  const ownerId = owner.dossier.id as DossierId;
  const otherId = other.dossier.id as DossierId;
  await expect(linkToProjet(ownerId, otherId, owner.id as UserId, db)).rejects.toThrow(
    "inaccessible",
  );
  expect(await db("edge_dossier__projet")).toEqual([]);
  const stranger = await createPersonne(db, { email: "stranger@example.test" });
  expect(await getDossierWorkspace(ownerId, stranger.id as UserId)).toBeUndefined();
});
