import { expect, test } from "vitest";
import { db } from "../setup/db.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { INTEGRATION_BASE_URL } from "../setup/integration-global.ts";
import { notificationFor, updateFollowers } from "./dossier-followers-http.ts";
import { setup } from "./instruction-groups.ts";

test("a stale follower-only save cannot remove an unseen follower", async () => {
  const { actor, receiver, dossier, read, save } = await setup();
  const original = await read();
  expect((await save(original.version, [actor.groupeId, receiver.groupeId])).status).toBe(200);
  const shared = await read();
  expect((await updateFollowers(receiver.cap, dossier, [receiver.email])).status).toBe(204);
  for (const { version } of [original, shared]) {
    expect((await save(version, undefined, [actor.email])).status).toBe(409);
  }
  expect(await db("edge_personne_follows_dossier").where({ dossier })).toMatchObject([
    { personne: receiver.id },
  ]);
  expect(
    (await save((await read()).version, undefined, [receiver.email, actor.email])).status,
  ).toBe(204);
});

test("only identical group names display department coverage and renaming invalidates stale choices", async () => {
  const { actor, receiver, read, save } = await setup();
  const [other] = await db("groupe_instructeurs").insert({ name: "Loire" }).returning("id");
  await db("groupe_instructeurs").insert([{ name: "LOIRE" }, { name: "Loiré" }]);
  await db("groupe_departement").insert([
    { groupe_instructeurs: receiver.groupeId, department: "44" },
    { groupe_instructeurs: other.id, department: "49" },
  ]);
  await db("group_routing_rule").insert({
    groupe_instructeurs: other.id,
    departments: ["85", "49"],
    access_level: "instruct",
  });
  const { version } = await read();
  await db("groupe_instructeurs").where({ id: receiver.groupeId }).update({ name: "Loire" });
  const { groups } = await read();
  expect(groups.map(({ name }) => name)).toEqual(
    expect.arrayContaining(["Bretagne", "LOIRE", "Loiré", "Loire (44)", "Loire (49, 85)"]),
  );
  expect((await save(version, [actor.groupeId, receiver.groupeId])).status).toBe(409);
});

test("an ineligible namesake is ignored and matching coverage uses a short Pitchou ID", async () => {
  const { receiver, read } = await setup();
  const name = "Pays de la Loire";
  const [other] = await db("groupe_instructeurs").insert({ name, active: false }).returning("id");
  expect((await read()).groups).toContainEqual(expect.objectContaining({ name }));
  await db("groupe_instructeurs").where({ id: other.id }).update({ active: true });
  const { groups } = await read();
  for (const id of [receiver.groupeId, other.id]) {
    expect(groups.find((group) => group.id === id)?.name).toBe(
      `${name} (sans département défini · ${id.slice(0, 8)})`,
    );
  }
});

test("an old or unversioned acknowledgment leaves the next group arrival unread", async () => {
  const { actor, receiver, dossier, read, save } = await setup();
  const share = async () => {
    expect((await save((await read()).version, [actor.groupeId, receiver.groupeId])).status).toBe(
      200,
    );
    return (await notificationFor(receiver.cap, dossier)).new_arrival!.detected_at;
  };
  const acknowledge = async (arrivalAt?: Date) => {
    const response = await fetchAuthenticated(
      receiver.cap,
      INTEGRATION_BASE_URL + "/dossiers/notifications",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dossier, arrival: true, arrivalAt }),
      },
    );
    expect(response.status).toBe(200);
    return (await response.json()).new_arrival;
  };
  const first = await share();
  expect((await save((await read()).version, [actor.groupeId])).status).toBe(200);
  const second = await share();
  expect(second).not.toEqual(first);
  expect(await acknowledge(first)).toEqual({ detected_at: second });
  expect(await acknowledge()).toEqual({ detected_at: second });
  expect(await acknowledge(second)).toBeNull();
});

test("an assignment refreshes the receiving group's session but leaves unrelated groups alone", async () => {
  const { actor, receiver, read, save } = await setup();
  async function revision(cap: string) {
    const response = await fetchAuthenticated(cap, INTEGRATION_BASE_URL + "/api/session");
    expect(response.status).toBe(200);
    return (await response.json()).authorizationVersion;
  }
  const original = await revision(actor.cap);
  const before = await revision(receiver.cap);
  const share = await save((await read()).version, [actor.groupeId, receiver.groupeId]);
  expect(share.status).toBe(200);
  expect(await share.json()).toEqual({ previous: original, current: original });
  const granted = await revision(receiver.cap);
  expect(granted).not.toEqual(before);
  expect((await save((await read()).version, [actor.groupeId])).status).toBe(200);
  expect(await revision(receiver.cap)).not.toEqual(granted);
  expect(await revision(actor.cap)).toEqual(original);
});

test("a stale choice cannot overwrite a new exclusion or use outdated departments", async () => {
  const { actor, receiver, dossier, read, save } = await setup();
  const selection = [actor.groupeId, receiver.groupeId];
  const initial = await read();
  await db("groupe_departement").insert({
    groupe_instructeurs: receiver.groupeId,
    department: "44",
  });
  expect((await save(initial.version, selection)).status).toBe(409);
  const current = await read();
  await db("dossier_group_override").insert({
    dossier,
    groupe_instructeurs: receiver.groupeId,
    mode: "exclude",
    access_level: "instruct",
  });
  expect((await save(current.version, selection, [actor.email])).status).toBe(409);
  expect(await db("dossier_group_override").where({ dossier })).toMatchObject([
    { mode: "exclude" },
  ]);
  expect(await db("edge_personne_follows_dossier").where({ dossier })).toHaveLength(0);
});
