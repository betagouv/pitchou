import { expect, test } from "vitest";
import type { DossierAssignment } from "@pitchou/types/capabilities.ts";
import { changeAssignments } from "@pitchou/server/dossierRouting.ts";
import { getDossiersListIds } from "@pitchou/server/database/dossier/list.ts";
import { db } from "../setup/db.ts";
import { INTEGRATION_BASE_URL } from "../setup/integration-global.ts";
import { fetchAuthenticated, sessionUserId } from "../helpers/auth.ts";
import {
  createDossier,
  createGroupeInstructeurs,
  createInstructeurWithCapToGroup,
  createInstructeurWithDossier,
} from "../factories/index.ts";
import { notificationFor } from "./dossier-followers-http.ts";

async function setup() {
  const actor = await createInstructeurWithDossier(db, { nomGroupe: "Bretagne" });
  const receiver = await createInstructeurWithCapToGroup(db, { nomGroupe: "Pays de la Loire" });
  const dossier = actor.dossier.id;
  const url = `${INTEGRATION_BASE_URL}/dossier/${dossier}/followers`;
  const load = (cap = actor.cap) => fetchAuthenticated(cap, url + "?includeGroups=true");
  const read = async (): Promise<DossierAssignment> => {
    const response = await load();
    expect(response.status).toBe(200);
    return response.json();
  };
  const save = (version: string, ids: string[], personneEmails?: string[], cap = actor.cap) =>
    fetchAuthenticated(cap, url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groups: { version, ids }, personneEmails }),
    });
  return { actor, receiver, dossier, read, save, load };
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
    204,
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
  expect(
    await db("email_notification_outbox").where({
      personne: receiver.id,
      dossier,
      kind: "arrival",
    }),
  ).toHaveLength(1);
  expect(await db("edge_personne_follows_dossier").where({ dossier })).toMatchObject([
    { personne: actor.id },
  ]);
  expect((await save(version, [actor.groupeId], [])).status).toBe(409);
  expect(await db("edge_personne_follows_dossier").where({ dossier })).toHaveLength(1);
  expect((await save((await read()).version, [actor.groupeId])).status).toBe(204);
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

test("a transfer changes only the selected dossier in a project", async () => {
  const { actor, receiver, dossier, read, save, load } = await setup();
  const other = await createDossier(db);
  const [project] = await db("projet").insert({ name: "Projet commun" }).returning("id");
  await changeAssignments(db, (trx) =>
    trx("edge_dossier__projet").insert(
      [dossier, other.id].map((id) => ({ projet: project.id, dossier: id, label: String(id) })),
    ),
  );
  const { version } = await read();
  expect((await save(version, [receiver.groupeId])).status).toBe(204);
  expect((await load(actor.cap)).status).toBe(403);
  expect((await load(receiver.cap)).status).toBe(200);
  expect(await db("edge_groupe_instructeurs__dossier").where({ dossier })).toMatchObject([
    { groupe_instructeurs: receiver.groupeId, access_level: "instruct" },
  ]);
  expect(await db("dossier_group_override").where({ dossier: other.id })).toHaveLength(0);
  expect(await db("notification").where({ dossier: other.id, personne: receiver.id })).toHaveLength(0);
  expect(
    await db("administration_event").where({ actor: actor.id, action: "dossier_assignment_saved" }),
  ).toHaveLength(2);
});
