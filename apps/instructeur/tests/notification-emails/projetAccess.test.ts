import { expect, test } from "vitest";
import { directDatabaseConnection as db } from "@pitchou/server/database.ts";
import { createProjetDossier } from "../helpers/projet.ts";
import { saveDossierUserAccess } from "@pitchou/server/administration/dossierAccess.ts";
import {
  saveDossierAssignment,
  listDossierAssignments,
} from "@pitchou/server/administration/groups/assignments.ts";
import { dossiersAccessibleToUser } from "@pitchou/server/database/dossier/access.ts";
import { createInstructeurWithDossier } from "../factories/index.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

test("a manual access change on one dossier applies to the whole projet", async () => {
  const actor = await createInstructeurWithDossier(db);
  const actorId = actor.id as UserId;
  await db("auth_permission_bundle").insert({ user_id: actorId, bundle: "administrateur" });
  const first = actor.dossier.id as DossierId;
  const second = await createProjetDossier(first, "Second", actorId, db);
  const [reader] = await db("auth_user").insert({ email: "reader@example.test" }).returning("id");
  await db("auth_permission_bundle").insert({ user_id: reader.id, bundle: "instructeur" });
  await saveDossierUserAccess(actorId, first, reader.id, "read");
  expect([...(await dossiersAccessibleToUser([first, second], reader.id)).values()]).toEqual([
    "lecture_complete",
    "lecture_complete",
  ]);
  await saveDossierUserAccess(actorId, second, reader.id, null);
  expect((await dossiersAccessibleToUser([first, second], reader.id)).size).toBe(0);
});

test("routing explanations include other dossiers of the project and group exclusions apply across the dossier", async () => {
  const actor = await createInstructeurWithDossier(db);
  const actorId = actor.id as UserId;
  await db("auth_permission_bundle").insert({ user_id: actorId, bundle: "administrateur" });
  const first = actor.dossier.id as DossierId;
  await db("dossier_user_access").insert({
    dossier: first,
    user_id: actorId,
    access_level: "instruct",
  });
  const second = await createProjetDossier(first, "Second", actorId, db);
  const [group] = await db("groupe_instructeurs")
    .insert({ name: "Department 71", active: true })
    .returning("id");
  await db("groupe_departement").insert({ groupe_instructeurs: group.id, department: "71" });
  await db("dossier").where({ id: first }).update({ primary_department: "21" });
  await db("dossier").where({ id: second }).update({ primary_department: "71" });
  const assignment = (await listDossierAssignments(first)).find((item) => item.id === group.id);
  expect(assignment).toMatchObject({ automatic: true, assigned: true, departments: ["71"] });
  await saveDossierAssignment(actorId, first, group.id, "exclude");
  expect((await listDossierAssignments(second)).find((item) => item.id === group.id)).toMatchObject(
    { assigned: false, mode: "exclude" },
  );
  expect(await db("dossier_group_override").where({ groupe_instructeurs: group.id })).toHaveLength(
    2,
  );
  const third = await createProjetDossier(second, "Third", actorId, db);
  expect((await listDossierAssignments(third)).find((item) => item.id === group.id)).toMatchObject({
    assigned: false,
    mode: "exclude",
  });
});
