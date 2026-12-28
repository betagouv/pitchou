import { afterAll, beforeAll, expect, test } from "vitest";
import { changeDossierAccess } from "@pitchou/server/dossierRouting.ts";
import { getDossiersListIds, getDossiersListPage } from "@pitchou/server/database/dossier/list.ts";
import { disposableAccessDatabase } from "../helpers/disposableAccessDatabase.ts";
import { seedList } from "./dossier-list-query/fixture.ts";

let fixture: Awaited<ReturnType<typeof disposableAccessDatabase>>;
let data: Awaited<ReturnType<typeof seedList>>;
beforeAll(async () => {
  fixture = await disposableAccessDatabase();
  data = await seedList(fixture.db);
}, 60_000);
afterAll(async () => {
  if (fixture) await fixture.close();
}, 60_000);

const search = (q: string, localisation?: string) =>
  getDossiersListIds(
    data.user,
    new URLSearchParams({ q, ...(localisation ? { localisation } : {}) }),
    "all",
    fixture.db,
  );

test("long searches retain every unique term and repeated words keep the same results", async () => {
  const params = new URLSearchParams({
    q: Array.from({ length: 65 }, (_, i) => `term${i}`).join(" "),
  });
  expect((await getDossiersListPage(data.user, params, "all", fixture.db)).total).toBe(0);
  expect(await getDossiersListIds(data.user, params, "all", fixture.db)).toEqual([]);
  const repeated = new URLSearchParams({ q: "Héron ".repeat(70) });
  expect((await getDossiersListPage(data.user, repeated, "all", fixture.db)).total).toBe(1);
});

test("the search finds a dossier by its Onagre creator's name, never their emails", async () => {
  expect(await search("lucie martin")).toEqual([data.dossiers[21]!.id]);
  expect(await search("garat joana")).toEqual([data.dossiers[25]!.id]);
  expect(await search("utiliser")).toEqual([]);
  expect(await search("creator example")).toEqual([]);
  // Dossier 33 is visible only as lecture, which never exposes the creator.
  expect(await search("", "france")).toContain(data.dossiers[33]!.id);
  expect(await search("creatrice", "france")).toEqual([]);
});

test("the search matches an entreprise porteur by name and SIRET", async () => {
  const dossier = data.dossiers[6]!.id;
  await fixture
    .db("entreprise")
    .insert({ siret: "43229623400029", legal_name: "Pichet Immobilier" });
  const [porteur] = await fixture
    .db("porteur_de_projet")
    .insert({ personne_morale: "43229623400029" })
    .returning("id");
  await fixture.db("dossier").where({ id: dossier }).update({ porteur_de_projet: porteur.id });
  expect(await search("pichet immobilier")).toEqual([dossier]);
  expect(await search("4322962340")).toEqual([dossier]);
});

test("the search matches déposants, mandataires and bénéficiaires, not the other acteurs", async () => {
  const dossier = data.dossiers[7]!.id;
  const people = await fixture
    .db("personne_physique")
    .insert(
      [
        ["Rousseau", "Jean-Baptiste"],
        ["Leroy", "Anne"],
        ["Bernard", "Odile"],
        ["Fabre", "Inès"],
      ].map(([last_name, first_names]) => ({ last_name, first_names })),
    )
    .returning("id");
  await fixture.db("dossier_acteur").insert(
    (
      ["deposant", "personne_contact", "beneficiaire_demarche_numerique", "beneficiaire"] as const
    ).map((involvement, index) => ({
      dossier,
      personne_physique: people[index]!.id,
      involvement,
    })),
  );
  expect(await search("rousseau jean-baptiste")).toEqual([dossier]);
  expect(await search("ines fabre")).toEqual([dossier]);
  expect(await search("leroy")).toEqual([]);
  expect(await search("odile")).toEqual([]);
});

test("terms can span multiple species, repeated impacts and dossier fields up to the term limit", async () => {
  const dossier = data.dossiers[4]!.id;
  const terms = Array.from({ length: 19 }, (_, i) => `taxon${i + 1}x`);
  await fixture.db("espece_protegee_reference").insert({
    cd_ref: "54321",
    classification: "oiseau",
    noms_vernaculaires: terms,
    noms_scientifiques: [],
  });
  await fixture
    .db("impact_espece")
    .insert([1, 2].map((nids) => ({ dossier, cd_ref: "54321", classification: "oiseau", nids })));
  expect(await search([...terms, "héron"].join(" "))).toEqual([dossier]);
  expect(await search([...terms, "Bordeaux"].join(" "))).toEqual([dossier]);
  expect(await search([...terms, "absent"].join(" "))).toEqual([]);
});

test("dossier edits replace search terms for both the page and the export", async () => {
  const id = data.dossiers[22]!.id;
  const query = "reserve cote or alesia 21150";
  await fixture
    .db("dossier")
    .where({ id })
    .update({
      name: "Réserve",
      departments: JSON.stringify(["21"]),
      communes: JSON.stringify([{ name: "Alésia", postalCode: "21150" }]),
    });
  const params = new URLSearchParams({ q: query });
  const page = () => getDossiersListPage(data.user, params, "all", fixture.db);
  expect((await page()).items.map((item) => item.id)).toEqual([id]);
  expect(await search(query)).toEqual([id]);

  await fixture
    .db("dossier")
    .where({ id })
    .update({
      name: "Canal",
      departments: JSON.stringify(["2A"]),
      communes: null,
    });
  expect((await page()).total).toBe(0);
  expect(await search("reserve")).toEqual([]);
  expect(await search("alesia")).toEqual([]);
  expect(await search("canal corse sud")).toEqual([id]);
});

test("creator search follows note changes and current access to the dossier", async () => {
  const { db } = fixture;
  const dossier = data.dossiers[23]!.id;
  const note = (source_key: string, name: string, year: number) => ({
    dossier,
    kind: "demande_creator",
    source_key,
    content: `Nom : ${name}\nEmail : private@example.org`,
    created_at: new Date(`${year}-01-01`),
  });
  await db("onagre_dossier_note").insert([
    note("first", "Flavie", 2024),
    note("second", "Béatrice", 2025),
  ]);
  expect(await search("flavie")).toEqual([dossier]);
  expect(await search("beatrice")).toEqual([]);
  await db("onagre_dossier_note").where({ source_key: "first" }).update({
    content: "Nom : ### Loïc - Ne pas utiliser\nEmail : private@example.org",
  });
  expect(await search("flavie")).toEqual([]);
  expect(await search("loic")).toEqual([dossier]);
  expect(await search("private")).toEqual([]);
  await db("onagre_dossier_note").where({ source_key: "first" }).delete();
  expect(await search("loic")).toEqual([]);
  expect(await search("beatrice")).toEqual([dossier]);

  await changeDossierAccess(db, (trx) =>
    trx("dossier_user_access").where({ dossier, user_id: data.user }).delete(),
  );
  expect(await search("projet 23", "france")).toContain(dossier);
  expect(await search("beatrice", "france")).toEqual([]);
});
