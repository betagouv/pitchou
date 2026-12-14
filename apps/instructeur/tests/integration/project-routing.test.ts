import { expect, test } from "vitest";
import { listDossierAssignments } from "@pitchou/server/administration/groups/assignments.ts";
import { createProjetDossier } from "../helpers/projet.ts";
import { recalculateAssignments } from "@pitchou/server/dossierRouting.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import { createDossier, createInstructeurWithDossier } from "../factories/index.ts";
import { db } from "../setup/db.ts";

const edges = (dossier: number) =>
  db("edge_groupe_instructeurs__dossier as e")
    .join("groupe_instructeurs as g", "g.id", "e.groupe_instructeurs")
    .where("e.dossier", dossier)
    .orderBy("g.name")
    .select("g.name", "e.access_level");

test("each dossier uses its own routing rules for both scoped and full recalculations", async () => {
  const actor = await createInstructeurWithDossier(db, { nomGroupe: "Original" });
  const first = actor.dossier.id as DossierId;
  const second = await createProjetDossier(first, "Second", actor.id as UserId, db);
  const alone = await createDossier(db, { primary_department: "21" });
  const [department] = await db("groupe_instructeurs")
    .insert({ name: "A department 71", active: true })
    .returning("id");
  await db("groupe_departement").insert({ groupe_instructeurs: department.id, department: "71" });
  const [reader] = await db("groupe_instructeurs")
    .insert({ name: "B readers 21", active: true })
    .returning("id");
  await db("group_routing_rule").insert({
    groupe_instructeurs: reader.id,
    departments: ["21"],
    communes: [],
    activites: [],
    access_level: "read",
  });
  await db("groupe_departement").insert({ groupe_instructeurs: reader.id, department: "71" });
  await db("dossier").where({ id: first }).update({ primary_department: "71" });
  await db("dossier").where({ id: second }).update({ primary_department: "21" });

  await db.transaction((trx) => recalculateAssignments(trx, { dossiers: [second], silent: true }));
  expect(await edges(first)).toEqual([{ name: "Original", access_level: "instruct" }]);
  const secondEdges = [{ name: "B readers 21", access_level: "read" }];
  expect(await edges(second)).toEqual(secondEdges);
  await db.transaction((trx) => recalculateAssignments(trx, { silent: true }));
  expect(await edges(first)).toEqual([
    { name: "A department 71", access_level: "instruct" },
    { name: "B readers 21", access_level: "instruct" },
  ]);
  expect(await edges(second)).toEqual(secondEdges);
  expect(await edges(alone.id)).toEqual([{ name: "B readers 21", access_level: "read" }]);

  const assignments = await listDossierAssignments(second, db);
  expect(
    assignments
      .filter((group) => [department.id, reader.id].includes(group.id))
      .map(({ name, automatic, assigned, accessLevel }) => ({
        name,
        automatic,
        assigned,
        accessLevel,
      })),
  ).toEqual([
    { name: "A department 71", automatic: false, assigned: false, accessLevel: null },
    { name: "B readers 21", automatic: true, assigned: true, accessLevel: "read" },
  ]);
  const aloneAssignments = await listDossierAssignments(alone.id, db);
  expect(
    aloneAssignments
      .filter((group) => [department.id, reader.id].includes(group.id))
      .map(({ automatic, accessLevel }) => ({ automatic, accessLevel })),
  ).toEqual([
    { automatic: false, accessLevel: null },
    { automatic: true, accessLevel: "read" },
  ]);
});
