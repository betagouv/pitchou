import { expect, test } from "vitest";
import { listUnmatchedDossiersForAdmin } from "@pitchou/server/database/dossier_admin/list.ts";
import {
  attachCapToGroupe,
  createCapDossier,
  createDossier,
  createGroupeInstructeurs,
  createInstructeurWithDossier,
  createPersonne,
} from "../factories/index.ts";
import { listCandidates, updateFollowers } from "./dossier-followers-http.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { getDossierStats } from "@pitchou/server/database/dossier/stats.ts";
import { sessionUserId } from "../helpers/auth.ts";
import { db } from "../setup/db.ts";
import { INTEGRATION_BASE_URL } from "../setup/integration-global.ts";

test("restricted readers see followers only on the requested dossier and cannot assign them", async () => {
  const actor = await createInstructeurWithDossier(db);
  const other = await createInstructeurWithDossier(db, {
    email: "other@scoped.fr",
    nomGroupe: "Other",
    demarcheNumber: 12345,
  });
  await db("edge_personne_follows_dossier").insert([
    { personne: actor.id, dossier: actor.dossier.id },
    { personne: actor.id, dossier: other.dossier.id },
    { personne: other.id, dossier: other.dossier.id },
  ]);
  const get = (path: string) =>
    fetchAuthenticated(actor.cap, INTEGRATION_BASE_URL + "/dossiers/" + path);
  const query = "?dossierId=" + other.dossier.id;
  const colleague = { personneEmail: other.email, followedDossierIds: [other.dossier.id] };
  const page = await (await get("page?localisation=france")).json();
  expect(page.items).toContainEqual(
    expect.objectContaining({ id: other.dossier.id, access: "lecture" }),
  );
  expect(page.followRelations).not.toContainEqual([other.email, expect.anything()]);
  expect(await (await get("relation-suivis")).json()).not.toContainEqual(colleague);
  expect((await listCandidates(actor.cap, other.dossier.id)).status).toBe(403);
  expect((await updateFollowers(actor.cap, other.dossier.id, [])).status).toBe(403);
  const followers = await (await get("relation-suivis" + query)).json();
  expect(followers).toHaveLength(2);
  expect(followers).toEqual(
    expect.arrayContaining([
      { personneEmail: actor.email, followedDossierIds: [other.dossier.id] },
      colleague,
    ]),
  );
  expect(await (await get("notifications" + query)).json()).toMatchObject([
    { dossier: other.dossier.id },
  ]);
  await db("edge_personne_follows_dossier")
    .where({ personne: actor.id, dossier: other.dossier.id })
    .delete();
  expect(await (await get("relation-suivis" + query)).json()).toEqual([colleague]);
  expect(await (await get("notifications" + query)).json()).toEqual([]);
  for (const endpoint of ["notifications", "relation-suivis"]) {
    expect((await get(endpoint + "?dossierId=")).status).toBe(400);
    expect((await get(endpoint + query + "&dossierId=1")).status).toBe(400);
  }
});

test("a signed-in instructeur without a group cannot read dossiers or follower emails", async () => {
  const owner = await createInstructeurWithDossier(db);
  await db("edge_personne_follows_dossier").insert({
    personne: owner.id,
    dossier: owner.dossier.id,
  });
  const user = await createPersonne(db);
  const { cap } = await createCapDossier(db, user.codeAcces);
  const id = owner.dossier.id;
  for (const path of [
    "/dossiers",
    "/dossiers/page",
    `/dossier/${id}`,
    `/dossier/${id}?lecture=1`,
    "/dossiers/relation-suivis",
    `/dossiers/relation-suivis?dossierId=${id}`,
  ]) {
    expect((await fetchAuthenticated(cap, INTEGRATION_BASE_URL + path)).status, path).toBe(403);
  }

  const group = await createGroupeInstructeurs(db, { name: "Archived group" });
  await db("groupe_instructeurs").where({ id: group.id }).update({ active: false });
  await attachCapToGroupe(db, cap, group.id);
  const followers = await fetchAuthenticated(
    cap,
    INTEGRATION_BASE_URL + "/dossiers/relation-suivis?dossierId=" + id,
  );
  expect(followers.status).toBe(403);
});

test("unassigned admin dossiers are paged in stable order, with the full count", async () => {
  await createInstructeurWithDossier(db);
  await db.raw(
    "insert into dossier(name,source) select 'Test '||n, 'onagre' from generate_series(1,43) n",
  );
  const first = await listUnmatchedDossiersForAdmin(db);
  const last = await listUnmatchedDossiersForAdmin(db, 100);
  expect(first).toMatchObject({ total: 43, pageCount: 3, page: 1 });
  expect(first.items).toHaveLength(20);
  expect(last.page).toBe(3);
  expect(last.items.map(({ name }) => name)).toEqual(["Test 41", "Test 42", "Test 43"]);
});

test("statistics count decisions once per dossier and use the latest phase", async () => {
  const actor = await createInstructeurWithDossier(db);
  const other = await createDossier(db, { depot_date: new Date("2026-01-02") });
  await db("evenement_phase_dossier").insert([
    { dossier: actor.dossier.id, phase: "Contrôle", timestamp: "2025-03-01" },
    { dossier: other.id, phase: "Contrôle", timestamp: "2025-03-01" },
    { dossier: other.id, phase: "Accompagnement amont", timestamp: "2026-02-01" },
  ]);
  await db("decision_administrative").insert(
    ["2026-02-02", "2026-03-01", "2025-04-03"].map((signature_date) => ({
      dossier: actor.dossier.id,
      signature_date,
    })),
  );
  const params = new URLSearchParams({
    today: "2026-06-01",
    recentSince: "2023-06-01",
  });
  const result = await fetchAuthenticated(
    actor.cap,
    INTEGRATION_BASE_URL + "/dossiers/statistiques?" + params,
  );
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({
    total: 2,
    controle: 1,
    currentYear: 1,
    previousYear: 1,
    accompagnement: 1,
    recent: 1,
    recentNonScientific: 1,
  });
});

test.each(["UTC", "Europe/Paris"])(
  "January 1 decisions use the browser calendar with PostgreSQL in %s",
  async (zone) => {
    const actor = await createInstructeurWithDossier(db);
    await db("evenement_phase_dossier").insert({
      dossier: actor.dossier.id,
      phase: "Contrôle",
      timestamp: "2024-12-01",
    });
    await db("decision_administrative").insert(
      ["2025-01-01", "2026-01-01"].map((signature_date) => ({
        dossier: actor.dossier.id,
        signature_date,
      })),
    );
    await db.transaction(async (trx) => {
      await trx.raw("select set_config('TimeZone', ?, true)", [zone]);
      const stats = await getDossierStats(
        sessionUserId(actor.cap),
        {
          today: "2026-01-01",
          recentSince: new Date("2023-01-01"),
        },
        trx,
      );
      expect(stats).toMatchObject({ currentYear: 1, previousYear: 1 });
    });
  },
);
