import { expect, test } from "vitest";
import { deleteEvenementsBeforeDate } from "@pitchou/server/database/evenements_metriques.ts";
import { getRecentSearchesForUser } from "@pitchou/server/database/dossier_search.ts";
import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { admin } from "../helpers/administration.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { db } from "../setup/db.ts";
import { ADMIN_BASE_URL, INTEGRATION_BASE_URL } from "../setup/integration-global.ts";

test("event pages and exports require an individual grant and preserve search details", async () => {
  const { cap, id } = await createInstructeurWithCapToGroup(db);
  const text = "Projet des Tilleuls";
  const details = {
    resultCount: 0,
    filters: { text, activitesPrincipales: ["Carrières"], especes: ["Aigle royal"] },
  };
  for (let i = 0; i < 2; i++) {
    const response = await fetchAuthenticated(
      cap,
      `${INTEGRATION_BASE_URL}/api/metriques/evenements`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "rechercherDesDossiers", details }),
      },
    );
    expect(response.status).toBe(200);
  }
  expect(await db("dossier_search").where({ personne: id }).pluck("text")).toEqual([text, text]);
  const actor = await admin();
  const read = (path: string) => fetchAuthenticated(actor.token, ADMIN_BASE_URL + path);
  const save = (grants: string[]) =>
    fetchAuthenticated(actor.token, `${ADMIN_BASE_URL}/api/users`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: actor.id,
        email: actor.email,
        active: true,
        bundles: ["administrateur"],
        grants,
        exclusions: [],
      }),
    });

  const routes = [
    "/evenements",
    "/api/evenements",
    "/api/evenements/types",
    "/api/evenements-metriques-csv",
  ];
  for (const route of routes) expect((await read(route)).status, route).toBe(403);
  expect((await read("/api/utilisateurs-aarri")).status).toBe(200);

  expect((await save(["admin:events:read"])).status).toBe(200);
  expect((await read("/evenements")).status).toBe(200);
  expect((await read("/api/evenements/types")).status).toBe(200);
  const list = await (await read("/api/evenements?evenement=rechercherDesDossiers")).json();
  expect(list.total).toBe(2);
  for (const row of list.evenements) expect(row.details).toEqual(details);
  const csv = await read("/api/evenements-metriques-csv");
  expect(csv.status).toBe(200);
  expect(await csv.text()).toContain(text);

  expect((await save([])).status).toBe(200);
  for (const route of routes) expect((await read(route)).status, route).toBe(403);
});

test("suggestions use each term's latest spelling without merging stored searches", async () => {
  const { id, cap } = await createInstructeurWithCapToGroup(db);
  const other = await admin();
  const searches = ["Marais", "Eolien", "ÉOLIEN", "Prairie", "Éolien"];
  await db("dossier_search").insert(
    searches.map((text, index) => ({
      personne: id,
      text,
      date: new Date(Date.UTC(2026, 0, index + 1)),
    })),
  );
  await db("dossier_search").insert({
    personne: other.id,
    text: "Forêt",
    date: new Date("2026-01-06"),
  });

  const response = await fetchAuthenticated(
    cap,
    INTEGRATION_BASE_URL + "/api/metriques/dernieres-recherches",
  );
  expect(await response.json()).toEqual(["Éolien", "Prairie", "Eolien"]);
  expect(await db("dossier_search").where({ personne: id }).orderBy("date").pluck("text")).toEqual(
    searches,
  );
});

test("the weekly cutoff applies to all searches while suggestions stay distinct", async () => {
  const { id } = await admin();
  const cutoff = new Date("2026-01-05T00:00:00Z");
  const searches = ["Expired", "First", "Second", "Third", "Fourth", "Second"];
  const rows = searches.map((text, index) => ({
    personne: id,
    text,
    date: new Date(cutoff.getTime() + (index - 1) * 86_400_000),
  }));
  await db("dossier_search").insert(rows);
  await db("evenement_metrique").insert(
    rows.map(({ personne, text, date }) => ({
      personne,
      date,
      evenement: "rechercherDesDossiers",
      details: { filters: { text } },
    })),
  );
  expect(await deleteEvenementsBeforeDate(cutoff, db)).toBe(1);
  expect(await db("dossier_search").orderBy("date").pluck("text")).toEqual(searches.slice(1));
  expect(await db("evenement_metrique").orderBy("date").pluck("details")).toEqual(
    searches.slice(1).map((text) => ({ filters: { text } })),
  );
  expect(await getRecentSearchesForUser(id, db)).toEqual(["Second", "Fourth", "Third"]);
});
