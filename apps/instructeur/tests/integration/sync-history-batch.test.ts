import { expect, test } from "vitest";
import { db } from "../setup/db.ts";
import { createDossier } from "../factories/dossier.ts";
import { logActionsDossier } from "@pitchou/server/database/action_dossier.ts";
import { markDossiersUnreadForFollowers } from "@pitchou/server/database/notification.ts";
import type { ActionDossierInitializer } from "@pitchou/types/database/public/ActionDossier.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

function actions(dossier: number, count: number): ActionDossierInitializer[] {
  return Array.from({ length: count }, (_, index) => ({
    dossier: dossier as DossierId,
    type: "champ_modifie",
    author_petitionnaire: true,
    data: { notification_field: "personne_contact.phone", to: String(index) },
  }));
}

test("large history writes persist every entry beyond PostgreSQL's parameter limit", async () => {
  const dossier = await createDossier(db);
  // Four bound columns per row: 17,000 rows exceed the 65,535-parameter limit.
  const count = 17_000;
  await db.transaction((trx) => logActionsDossier(actions(dossier.id, count), trx));
  const saved = await db("action_dossier").select("data", "author_petitionnaire");
  expect(saved).toHaveLength(count);
  expect(saved.every(({ author_petitionnaire }) => author_petitionnaire)).toBe(true);
  expect(new Set(saved.map(({ data }) => data.to)).size).toBe(count);
});

test("a failure in a later history batch rolls back every batch and the caller's changes", async () => {
  const dossier = await createDossier(db);
  const rows = [...actions(dossier.id, 1_200), ...actions(-1, 1)];
  await expect(
    db.transaction(async (trx) => {
      await trx("dossier").where({ id: dossier.id }).update({ name: "Must roll back" });
      await logActionsDossier(rows, trx);
    }),
  ).rejects.toThrow(/foreign key/u);
  expect(await db("action_dossier")).toEqual([]);
  expect((await db("dossier").where({ id: dossier.id }).first()).name).toBe(dossier.name);
});

test("history writes remain atomic without a caller transaction", async () => {
  const dossier = await createDossier(db);
  await expect(
    logActionsDossier([...actions(dossier.id, 1_200), ...actions(-1, 1)], db),
  ).rejects.toThrow(/foreign key/u);
  expect(await db("action_dossier")).toEqual([]);
});

test("a large sync refreshes unread flags for every matching dossier and follower", async () => {
  // 128 dossiers with 128 followers exceed the parameter limit at four values per row.
  await db.raw(`INSERT INTO dossier (name, source)
    SELECT 'Dossier ' || n, 'demarche_numerique' FROM generate_series(1, 128) n`);
  await db.raw(`INSERT INTO auth_user (email)
    SELECT 'user' || n || '@example.test' FROM generate_series(1, 128) n`);
  await db.raw(`INSERT INTO edge_personne_follows_dossier (dossier, personne)
    SELECT d.id, u.id FROM dossier d CROSS JOIN auth_user u`);
  await db.raw(`INSERT INTO action_dossier (dossier, type, author_petitionnaire, data, created_at)
    SELECT d.id, 'champ_modifie', a.applicant, jsonb_build_object('notification', a.should_notify), a.detected_at
    FROM dossier d CROSS JOIN (VALUES
      (true, true, '2025-12-31T00:00:00Z'::timestamptz),
      (true, true, '2026-01-01T00:00:00.123456Z'),
      (false, true, '2026-01-02T00:00:00Z'),
      (true, false, '2026-01-03T00:00:00Z')
    ) AS a(applicant, should_notify, detected_at)`);
  const ids: DossierId[] = await db("dossier").pluck("id");
  // The follow trigger creates notifications. Exercise both inserts and updates.
  await db("notification").where({ dossier: ids[0] }).delete();
  const changed = new Map(ids.map((id) => [id, new Date()]));
  await db.transaction((trx) => markDossiersUnreadForFollowers(changed, trx));
  const unread = await db("notification")
    .where({ viewed: false, updated_at: new Date("2026-01-01T00:00:00.123Z") })
    .count("* as total")
    .first();
  expect(Number(unread?.total)).toBe(128 * 128);
});

test("a long list of changed dossier IDs preserves previously dismissed arrivals", async () => {
  const { id } = await createDossier(db);
  const [user] = await db("auth_user").insert({ email: "follower@example.test" }).returning("id");
  const pair = { dossier: id, personne: user.id };
  await db("edge_personne_follows_dossier").insert(pair);
  await db("notification").where(pair).update({ viewed: true, arrival_viewed: true });
  await db("action_dossier").insert({
    dossier: id,
    type: "champ_modifie",
    author_petitionnaire: true,
    data: { notification: true },
  });
  const changed = new Map<DossierId, Date>();
  const now = new Date();
  for (let i = 0; i < 65_535; i++) changed.set((id + i) as DossierId, now);
  await markDossiersUnreadForFollowers(changed, db);
  expect(await db("notification").where(pair).first()).toMatchObject({
    viewed: false,
    arrival_viewed: true,
  });
});
