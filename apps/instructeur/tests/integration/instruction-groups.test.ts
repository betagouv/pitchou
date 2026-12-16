import { expect, test } from "vitest";
import { changeAssignments } from "@pitchou/server/dossierRouting.ts";
import { getDossiersListIds } from "@pitchou/server/database/dossier/list.ts";
import { db } from "../setup/db.ts";
import { sessionUserId } from "../helpers/auth.ts";
import {
  attachDossierToGroupe,
  createCapDossier,
  createDossier,
  createGroupeInstructeurs,
  createPersonne,
} from "../factories/index.ts";
import { notificationFor } from "./dossier-followers-http.ts";
import { setup } from "./instruction-groups.ts";

// Transfers return before the notification worker finishes writing history. Wait for
// the claim to be released so the next test can safely truncate the database.
async function expectArrivalDispatch(dossier: number, personne: number) {
  await expect
    .poll(() =>
      db("email_notification_outbox").where({
        personne,
        dossier,
        kind: "arrival",
      }),
    )
    .toMatchObject([
      {
        attempt_count: 1,
        claimed_at: null,
        message: {
          htmlContent: expect.stringContaining("attribué à votre groupe instructeur"),
        },
      },
    ]);
}

test("a transfer marks even a historical dossier new only for the receiving group", async () => {
  const { actor, receiver, dossier, read, save } = await setup();
  await db("notification_arrival").where({ dossier }).delete();
  await db("notification").insert(
    [actor, receiver].map(({ id }) => ({
      dossier,
      personne: id,
      viewed: true,
      arrival_viewed: true,
    })),
  );
  await db("email_notification_preferences")
    .where({ personne: receiver.id })
    .update({ arrival: true });
  await db("group_routing_rule").insert({
    groupe_instructeurs: receiver.groupeId,
    departments: ["44"],
    activites: ["autre"],
  });
  const { version, groups } = await read();
  expect(groups).toContainEqual({
    id: receiver.groupeId,
    name: "Pays de la Loire",
    assigned: false,
    departments: ["44"],
  });
  expect((await save(version, [actor.groupeId, receiver.groupeId], [actor.email])).status).toBe(
    200,
  );
  expect((await notificationFor(receiver.cap, dossier)).new_arrival).toBeTruthy();
  expect((await notificationFor(actor.cap, dossier)).new_arrival).toBeNull();
  expect(
    await getDossiersListIds(
      sessionUserId(receiver.cap),
      new URLSearchParams("nouveaute=oui"),
      "all",
      db,
    ),
  ).toContain(dossier);
  await expectArrivalDispatch(dossier, receiver.id);
  expect(await db("edge_personne_follows_dossier").where({ dossier })).toMatchObject([
    { personne: actor.id },
  ]);
  expect((await save(version, [actor.groupeId], [])).status).toBe(409);
  expect(await db("edge_personne_follows_dossier").where({ dossier })).toHaveLength(1);
  expect((await save((await read()).version, [actor.groupeId])).status).toBe(200);
  expect(await db("edge_groupe_instructeurs__dossier").where({ dossier })).toMatchObject([
    { groupe_instructeurs: actor.groupeId },
  ]);
  expect(await db("dossier_group_override").where({ dossier })).toMatchObject([
    { groupe_instructeurs: receiver.groupeId, mode: "exclude" },
  ]);
});

test("rejects empty, hidden, duplicated and unauthorized changes without side effects", async () => {
  const { actor, receiver, dossier, read, save, load } = await setup();
  const inactive = await createGroupeInstructeurs(db, { name: "Archivé" });
  await changeAssignments(db, async (trx) => {
    await trx("groupe_instructeurs").where({ id: inactive.id }).update({ active: false });
    await trx("dossier_group_override").insert({
      dossier,
      groupe_instructeurs: receiver.groupeId,
      mode: "include",
      access_level: "read",
    });
  });
  const { groups, version } = await read();
  expect(groups.map((g) => g.id)).toEqual([actor.groupeId]);
  for (const ids of [
    [],
    [actor.groupeId, actor.groupeId],
    [inactive.id],
    [receiver.groupeId],
    ["unknown"],
  ]) {
    expect((await save(version, ids, [actor.email])).status).toBe(400);
  }
  expect((await load(receiver.cap)).status).toBe(403);
  expect((await save(version, [actor.groupeId], undefined, receiver.cap)).status).toBe(403);
  expect(await db("edge_personne_follows_dossier").where({ dossier })).toHaveLength(0);
  expect(await db("dossier_group_override").where({ dossier })).toMatchObject([
    { access_level: "read" },
  ]);
});

test("a direct instructor can transfer a dossier without changing a read-only grant", async () => {
  const { receiver, dossier, load, save } = await setup();
  const instructor = await createPersonne(db);
  const { cap } = await createCapDossier(db, instructor.codeAcces);
  const reader = await createGroupeInstructeurs(db, { name: "Lecture" });
  const grant = { dossier, groupe_instructeurs: reader.id, mode: "include", access_level: "read" };
  await changeAssignments(db, async (trx) => {
    await trx("dossier_user_access").insert({
      dossier,
      user_id: instructor.id,
      access_level: "instruct",
    });
    await trx("dossier_group_override").insert(grant);
  });
  const assignment = await load(cap);
  expect(assignment.status).toBe(200);
  const { version, groups } = await assignment.json();
  expect(groups).not.toContainEqual(expect.objectContaining({ id: reader.id }));
  const transfer = await save(version, [receiver.groupeId], undefined, cap);
  expect(transfer.status).toBe(200);
  await expectArrivalDispatch(dossier, receiver.id);
  expect(await transfer.json()).toMatchObject({ current: expect.any(String) });
  expect(await db("dossier_group_override").where(grant)).toHaveLength(1);
  expect(
    await db("edge_groupe_instructeurs__dossier").where({
      dossier,
      groupe_instructeurs: reader.id,
      access_level: "read",
    }),
  ).toHaveLength(1);
});

test("a transfer changes only the selected dossier in a project", async () => {
  const { actor, receiver, dossier, read, save, load } = await setup();
  const other = await createDossier(db);
  await attachDossierToGroupe(db, other.id, actor.groupeId);
  const [project] = await db("projet").insert({ name: "Projet commun" }).returning("id");
  await changeAssignments(db, (trx) =>
    trx("edge_dossier__projet").insert(
      [dossier, other.id].map((id) => ({ projet: project.id, dossier: id, label: String(id) })),
    ),
  );
  const { version } = await read();
  const transfer = await save(version, [receiver.groupeId]);
  expect(transfer.status).toBe(200);
  await expectArrivalDispatch(dossier, receiver.id);
  expect(await transfer.json()).toMatchObject({ current: null });
  expect((await load(actor.cap)).status).toBe(403);
  expect((await load(receiver.cap)).status).toBe(200);
  expect(await db("edge_groupe_instructeurs__dossier").where({ dossier })).toMatchObject([
    { groupe_instructeurs: receiver.groupeId, access_level: "instruct" },
  ]);
  expect(await db("edge_groupe_instructeurs__dossier").where({ dossier: other.id })).toMatchObject([
    { groupe_instructeurs: actor.groupeId, access_level: "instruct" },
  ]);
  expect(
    await db("email_notification_outbox").where({ dossier: other.id, personne: receiver.id }),
  ).toHaveLength(0);
  expect(await db("dossier_group_override").where({ dossier: other.id })).toHaveLength(0);
  expect(await db("notification").where({ dossier: other.id, personne: receiver.id })).toHaveLength(
    0,
  );
  expect(
    await db("administration_event").where({ actor: actor.id, action: "dossier_assignment_saved" }),
  ).toHaveLength(2);
});
