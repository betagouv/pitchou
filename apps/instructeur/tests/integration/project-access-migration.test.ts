import { expect, test } from "vitest";
import { disposableAccessDatabase } from "../helpers/disposableAccessDatabase.ts";
import { dossiersAccessibleToUser } from "@pitchou/server/database/dossier/access.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

test("keeps inherited instruction over automatic read access and respects explicit overrides", async () => {
  const fixture = await disposableAccessDatabase("20261214110000");
  const { db } = fixture;
  try {
    const [first, second, unrelated] = await db("dossier")
      .insert(
        ["21", "71", "99"].map((department) => ({
          name: department,
          primary_department: department,
          source: "onagre",
        })),
      )
      .returning("id");
    const [project] = await db("projet").insert({ name: "Two demandes" }).returning("id");
    const linked: DossierId[] = [first.id, second.id];
    await db("edge_dossier__projet").insert(
      linked.map((dossier) => ({
        dossier,
        projet: project.id,
        label: String(dossier),
      })),
    );
    const [automatic, manual, excluded] = await db("groupe_instructeurs")
      .insert(["Routed", "Explicit", "Excluded"].map((name) => ({ name })))
      .returning("id");
    await db("groupe_departement").insert([
      { groupe_instructeurs: automatic.id, department: "21" },
      { groupe_instructeurs: excluded.id, department: "71" },
    ]);
    await db("group_routing_rule").insert({
      groupe_instructeurs: automatic.id,
      departments: ["71"],
      access_level: "read",
    });
    await db("dossier_group_override").insert([
      ...linked.map((dossier) => ({
        dossier,
        groupe_instructeurs: manual.id,
        mode: "include",
        access_level: "read",
      })),
      { dossier: second.id, groupe_instructeurs: excluded.id, mode: "exclude" },
    ]);
    await db("edge_groupe_instructeurs__dossier").insert([
      ...linked.map((dossier) => ({ dossier, groupe_instructeurs: automatic.id })),
      { dossier: second.id, groupe_instructeurs: excluded.id },
      { dossier: unrelated.id, groupe_instructeurs: automatic.id },
    ]);
    const [reader, member] = await db("auth_user")
      .insert([{ email: "direct@example.org" }, { email: "member@example.org" }])
      .returning("id");
    await db("auth_permission_bundle").insert(
      [reader, member].map(({ id }) => ({ user_id: id, bundle: "instructeur" })),
    );
    await db("user_groupe").insert(
      [manual, excluded].map(({ id }) => ({ user_id: member.id, groupe_instructeurs: id })),
    );
    await db("email_notification_preferences")
      .where({ personne: member.id })
      .update({ arrival: true });
    await db("dossier_user_access").insert(
      linked.map((dossier) => ({
        dossier,
        user_id: reader.id,
        access_level: "instruct",
      })),
    );
    const [arrival] = await db("email_notification_groupe_arrival")
      .insert({ dossier: second.id, groupe_instructeurs: excluded.id })
      .returning("revision");
    await db("email_notification_outbox").insert({
      dossier: second.id,
      personne: member.id,
      kind: "arrival",
      batch_key: arrival.revision,
      due_at: new Date(),
    });
    const direct = await db("dossier_user_access").orderBy("dossier");
    const overrides = await db("dossier_group_override").orderBy([
      "dossier",
      "groupe_instructeurs",
    ]);
    await fixture.migrateToLatest();

    expect(await db("dossier_user_access").orderBy("dossier")).toEqual(direct);
    expect(await db("dossier_group_override")).toEqual(
      expect.arrayContaining([
        ...overrides,
        {
          dossier: second.id,
          groupe_instructeurs: automatic.id,
          mode: "include",
          access_level: "instruct",
        },
      ]),
    );
    expect(await db("dossier_group_override")).toHaveLength(overrides.length + 1);
    expect(
      await db("edge_groupe_instructeurs__dossier")
        .where({ groupe_instructeurs: automatic.id })
        .orderBy("dossier"),
    ).toMatchObject([
      { dossier: first.id, access_level: "instruct" },
      { dossier: second.id, access_level: "instruct" },
      { dossier: unrelated.id, access_level: "instruct" },
    ]);
    expect(
      await db("edge_groupe_instructeurs__dossier").where({ groupe_instructeurs: excluded.id }),
    ).toEqual([]);
    const access = await dossiersAccessibleToUser(linked, member.id as UserId, db);
    for (const id of linked) expect(access.get(id)).toBe("lecture_complete");
    expect(await db("email_notification_outbox")).toMatchObject([
      { status: "cancelled", cancellation_reason: "transferred_group" },
    ]);
    expect(await db("email_notification_history").where({ event: "cancelled" })).toHaveLength(1);
    expect(
      await db("administration_event").where({ action: "dossier_access_separated" }),
    ).toHaveLength(1);
  } finally {
    await fixture.close();
  }
}, 60_000);

test.each([false, true])(
  "reconciles follows and queued emails without group edge changes (restricted reading remains: %s)",
  async (restricted) => {
    const fixture = await disposableAccessDatabase("20261214110000");
    const { db } = fixture;
    try {
      const [first, second] = await db("dossier")
        .insert(["First", "Second"].map((name) => ({ name, source: "pitchou" })))
        .returning("id");
      const [project] = await db("projet").insert({ name: "Direct only" }).returning("id");
      await db("edge_dossier__projet").insert(
        [first, second].map(({ id }) => ({
          dossier: id,
          projet: project.id,
          label: String(id),
        })),
      );
      const [user] = await db("auth_user").insert({ email: "direct@example.org" }).returning("id");
      await db("auth_permission_bundle").insert({ user_id: user.id, bundle: "instructeur" });
      if (restricted) {
        const [group] = await db("groupe_instructeurs")
          .insert({ name: "Other service" })
          .returning("id");
        await db("user_groupe").insert({ user_id: user.id, groupe_instructeurs: group.id });
      }
      await db("email_notification_preferences")
        .where({ personne: user.id })
        .update({ assignment: true, novelty: true });
      await db("dossier_user_access").insert({
        dossier: first.id,
        user_id: user.id,
        access_level: "read",
      });
      await db("edge_personne_follows_dossier").insert(
        [first, second].map(({ id }) => ({
          dossier: id,
          personne: user.id,
        })),
      );
      if (restricted) {
        const [author] = await db("auth_user")
          .insert({ email: "author@example.org" })
          .returning("id");
        await db("action_dossier").insert({
          dossier: second.id,
          author_personne: author.id,
          type: "commentaire_ajoute",
          created_at: new Date("2026-12-13T15:00:00Z"),
        });
      }
      await db("email_notification_outbox").insert({
        dossier: second.id,
        personne: user.id,
        kind: restricted ? "novelty" : "assignment",
        batch_key: "2026-12-14",
        due_at: new Date(),
      });
      await fixture.migrateToLatest();
      expect(await db("edge_personne_follows_dossier").orderBy("dossier").pluck("dossier")).toEqual(
        restricted ? [first.id, second.id] : [first.id],
      );
      expect(await db("email_notification_outbox")).toMatchObject([
        { status: "cancelled", cancellation_reason: "lost_access" },
      ]);
    } finally {
      await fixture.close();
    }
  },
  60_000,
);
