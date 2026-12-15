import { expect, test } from "vitest";
import { directDatabaseConnection as db } from "@pitchou/server/database.ts";
import { createProjetDossier } from "../helpers/projet.ts";
import {
  saveDossierUserAccess,
  listDossierUserAccess,
} from "@pitchou/server/administration/dossierAccess.ts";
import {
  saveDossierAssignment,
  listDossierAssignments,
} from "@pitchou/server/administration/groups/assignments.ts";
import { dossiersAccessibleToUser } from "@pitchou/server/database/dossier/access.ts";
import { createInstructeurWithDossier } from "../factories/index.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

test("direct grants, upgrades and removals are independent for linked dossiers", async () => {
  const actor = await createInstructeurWithDossier(db);
  const actorId = actor.id as UserId;
  await db("auth_permission_bundle").insert({ user_id: actorId, bundle: "administrateur" });
  const first = actor.dossier.id as DossierId;
  const second = await createProjetDossier(first, "Second", actorId, db);
  const [reader] = await db("auth_user").insert({ email: "reader@example.test" }).returning("id");
  await db("auth_permission_bundle").insert({ user_id: reader.id, bundle: "instructeur" });
  await saveDossierUserAccess(actorId, first, reader.id, "read");
  const access = () => dossiersAccessibleToUser([first, second], reader.id);
  expect(await access()).toEqual(new Map([[first, "lecture_complete"]]));
  expect((await listDossierUserAccess(second)).grants).toEqual([]);
  await saveDossierUserAccess(actorId, second, reader.id, "instruct");
  expect(await access()).toEqual(
    new Map([
      [first, "lecture_complete"],
      [second, "complet"],
    ]),
  );
  expect((await listDossierUserAccess(first)).grants).toMatchObject([
    { user_id: reader.id, access_level: "read", effective_access: "lecture_complete" },
  ]);
  await saveDossierUserAccess(actorId, second, reader.id, null);
  expect(await access()).toEqual(new Map([[first, "lecture_complete"]]));
});

test("routing explanations and manual overrides only affect the selected dossier", async () => {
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
  const assignment = async (id: DossierId) =>
    (await listDossierAssignments(id)).find((item) => item.id === group.id);
  expect(await assignment(first)).toMatchObject({
    automatic: false,
    assigned: false,
    departments: [],
  });
  await saveDossierAssignment(actorId, first, group.id, "include", "read");
  expect(await assignment(first)).toMatchObject({
    assigned: true,
    mode: "include",
    accessLevel: "read",
  });
  expect(await assignment(second)).toMatchObject({
    automatic: true,
    assigned: true,
    departments: ["71"],
    accessLevel: "instruct",
  });
  await saveDossierAssignment(actorId, second, group.id, "exclude");
  expect(await assignment(first)).toMatchObject({ mode: "include", accessLevel: "read" });
  expect(await assignment(second)).toMatchObject({ assigned: false, mode: "exclude" });
  await saveDossierAssignment(actorId, first, group.id, "auto");
  expect(await assignment(first)).toMatchObject({ assigned: false, mode: "auto" });
  expect(await assignment(second)).toMatchObject({ assigned: false, mode: "exclude" });
  const third = await createProjetDossier(first, "Third", actorId, db);
  expect(await db("dossier_user_access").where({ dossier: third })).toEqual([]);
  expect(await db("dossier_group_override").where({ dossier: third })).toEqual([]);
});
