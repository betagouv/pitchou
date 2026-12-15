import { expect, test } from "vitest";
import {
  listDossierAssignments,
  saveDossierAssignment,
} from "@pitchou/server/administration/groups/assignments.ts";
import { dossiersAccessibleToUser } from "@pitchou/server/database/dossier/access.ts";
import { recalculateAssignments } from "@pitchou/server/dossierRouting.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import { disposableAccessDatabase } from "../helpers/disposableAccessDatabase.ts";

test("inherited groups become editable per-dossier inclusions without disturbing follows or queued mail", async () => {
  const fixture = await disposableAccessDatabase("20261214110000");
  const { db } = fixture;
  try {
    const [source, target] = await db("dossier")
      .insert([
        { name: "Routed", source: "onagre", primary_department: "21" },
        { name: "No department", source: "onagre" },
      ])
      .returning("id");
    const [project] = await db("projet").insert({ name: "Linked" }).returning("id");
    const ids = [source.id, target.id];
    await db("edge_dossier__projet").insert(
      ids.map((dossier) => ({ dossier, projet: project.id, label: String(dossier) })),
    );
    const [instructors, readers, local] = await db("groupe_instructeurs")
      .insert(["Instructors", "Readers", "Manual read"].map((name) => ({ name })))
      .returning("id");
    await db("groupe_departement").insert({
      department: "21",
      groupe_instructeurs: instructors.id,
    });
    await db("group_routing_rule").insert({
      departments: ["21"],
      groupe_instructeurs: readers.id,
      access_level: "read",
    });
    await db("dossier_group_override").insert(
      ids.map((dossier) => ({
        dossier,
        groupe_instructeurs: local.id,
        mode: "include",
        access_level: dossier === target.id ? "read" : "instruct",
      })),
    );
    await db("edge_groupe_instructeurs__dossier").insert(
      ids.flatMap((dossier) => [
        { dossier, groupe_instructeurs: instructors.id, access_level: "instruct" },
        { dossier, groupe_instructeurs: readers.id, access_level: "read" },
        { dossier, groupe_instructeurs: local.id, access_level: "instruct" },
      ]),
    );
    const [agent, admin] = await db("auth_user")
      .insert([{ email: "agent@example.org" }, { email: "admin@example.org" }])
      .returning("id");
    await db("auth_permission_bundle").insert([
      { user_id: agent.id, bundle: "instructeur" },
      { user_id: admin.id, bundle: "administrateur" },
    ]);
    await db("user_groupe").insert({ user_id: agent.id, groupe_instructeurs: instructors.id });
    const follow = { dossier: target.id, personne: agent.id };
    await db("edge_personne_follows_dossier").insert(follow);
    await db("email_notification_preferences")
      .where({ personne: agent.id })
      .update({ arrival: true });
    const [arrival] = await db("email_notification_groupe_arrival")
      .insert({ dossier: target.id, groupe_instructeurs: instructors.id })
      .returning("*");
    const [email] = await db("email_notification_outbox")
      .insert({
        ...follow,
        kind: "arrival",
        batch_key: arrival.revision,
        due_at: new Date(),
      })
      .returning("*");

    await fixture.migrateToLatest();
    await db.transaction((trx) => recalculateAssignments(trx, { silent: true }));
    expect(
      await db("administration_event").where({ action: "dossier_access_separated" }).first(),
    ).toMatchObject({ data: { dossierCount: 2, preservedGroupCount: 2 } });
    expect(await db("dossier_group_override").where({ dossier: source.id })).toMatchObject([
      { groupe_instructeurs: local.id },
    ]);
    const groups = await listDossierAssignments(target.id, db);
    expect(groups.find((g) => g.id === instructors.id)).toMatchObject({
      mode: "include",
      automatic: false,
      accessLevel: "instruct",
    });
    for (const group of [readers, local]) {
      expect(groups.find((g) => g.id === group.id)).toMatchObject({
        mode: "include",
        accessLevel: "read",
      });
    }
    const access = () => dossiersAccessibleToUser(ids, agent.id as UserId, db);
    expect(await access()).toEqual(new Map(ids.map((id) => [id, "complet"])));
    expect(await db("edge_personne_follows_dossier")).toMatchObject([follow]);
    expect(
      await db("email_notification_groupe_arrival").where({
        groupe_instructeurs: instructors.id,
        dossier: target.id,
      }),
    ).toEqual([arrival]);
    expect(await db("email_notification_outbox")).toEqual([email]);
    expect(await db("email_notification_history")).toEqual([]);
    await saveDossierAssignment(admin.id, target.id, instructors.id, "auto", "instruct", db);
    expect(await access()).toEqual(
      new Map([
        [source.id, "complet"],
        [target.id, "lecture"],
      ]),
    );
    expect(await db("email_notification_outbox")).toMatchObject([
      { id: email.id, status: "cancelled" },
    ]);
  } finally {
    await fixture.close();
  }
}, 60_000);
