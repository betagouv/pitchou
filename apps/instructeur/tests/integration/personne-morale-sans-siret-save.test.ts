import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { savePorteursDeProjet } from "@pitchou/server/database/porteur_de_projet.ts";
import { getDossierFull, getDossiersSummariesForUser } from "@pitchou/server/database/dossier.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import type {
  PorteurDeProjetInitializer,
  PorteurDeProjetPersonneMoraleSansSiret,
} from "@pitchou/types/porteurDeProjet.ts";
import { createDossier } from "../factories/dossier.ts";
import { createInstructeurWithDossier } from "../factories/index.ts";
import { SIRET, count, morale, physique } from "../factories/porteurDeProjet.ts";
import { disposableAccessDatabase } from "../helpers/disposableAccessDatabase.ts";
import { truncateAll } from "../setup/truncate.ts";

let fixture: Awaited<ReturnType<typeof disposableAccessDatabase>>;
beforeAll(async () => {
  fixture = await disposableAccessDatabase();
}, 60_000);
afterAll(async () => {
  if (fixture) await fixture.close();
});
beforeEach(async () => truncateAll(fixture.db));

const declared: PorteurDeProjetPersonneMoraleSansSiret = {
  type: "personne_morale_sans_siret",
  name: "Commune de Tours",
  address: "1 rue de la Mairie",
  siren: null,
};
const withSiren: PorteurDeProjetPersonneMoraleSansSiret = { ...declared, siren: "123456789" };
async function save(entries: [number, PorteurDeProjetInitializer][]) {
  await savePorteursDeProjet(
    new Map(entries as [DossierId, PorteurDeProjetInitializer][]),
    fixture.db,
  );
}
async function link(dossier: number) {
  return fixture
    .db("dossier")
    .join("porteur_de_projet", "porteur_de_projet.id", "dossier.porteur_de_projet")
    .where("dossier.id", dossier)
    .first("porteur_de_projet.*");
}

test("a personne morale sans SIRET roundtrips through full and summary reads and updates in place", async () => {
  const { db } = fixture;
  const instructeur = await createInstructeurWithDossier(db);
  const id = instructeur.dossier.id as DossierId;
  const user = instructeur.id as UserId;
  await save([[id, declared]]);
  const before = await link(id);
  expect((await getDossierFull(id, user, db))?.porteur_de_projet).toEqual(declared);
  expect((await getDossiersSummariesForUser(user, db))[0].porteur_de_projet).toEqual({
    type: declared.type,
    name: declared.name,
  });
  await save([[id, withSiren]]);
  expect(await link(id)).toEqual(before);
  expect((await getDossierFull(id, user, db))?.porteur_de_projet).toEqual(withSiren);
  expect(await count(db, "personne_morale_sans_siret")).toBe(1);
});

test("identical names and SIRENs never merge personnes morales sans SIRET", async () => {
  const { db } = fixture;
  const a = await createDossier(db);
  const b = await createDossier(db);
  await save([
    [a.id, withSiren],
    [b.id, withSiren],
  ]);
  const first = await link(a.id);
  const second = await link(b.id);
  expect(first.id).not.toBe(second.id);
  expect(first.personne_morale_sans_siret).not.toBe(second.personne_morale_sans_siret);
  await save([[a.id, { ...declared, name: "Commune renommée" }]]);
  expect(
    await db("personne_morale_sans_siret")
      .where({ id: second.personne_morale_sans_siret })
      .first("name", "siren"),
  ).toEqual({ name: withSiren.name, siren: withSiren.siren });
});

test("changing the porteur deletes the personne morale sans SIRET it no longer uses", async () => {
  const { db } = fixture;
  const a = await createDossier(db);
  const b = await createDossier(db);
  await save([
    [a.id, declared],
    [b.id, morale(SIRET)],
  ]);
  const old = await link(a.id);
  await save([[a.id, morale(SIRET)]]);
  expect(await link(a.id)).toEqual(await link(b.id));
  expect(await db("porteur_de_projet").where({ id: old.id })).toEqual([]);
  expect(await count(db, "personne_morale_sans_siret")).toBe(0);
  await save([[a.id, declared]]);
  await save([[a.id, physique("Martin")]]);
  expect((await link(a.id)).personne_physique).not.toBeNull();
  await save([[a.id, declared]]);
  const last = await link(a.id);
  await save([[a.id, undefined]]);
  expect(await db("porteur_de_projet").where({ id: last.id })).toEqual([]);
  expect(await count(db, "personne_morale_sans_siret")).toBe(0);
  expect((await link(b.id)).personne_morale).toBe(SIRET);
});

test("deleting a dossier deletes its personne morale sans SIRET but keeps a shared one", async () => {
  const { db } = fixture;
  const a = await createDossier(db);
  const b = await createDossier(db);
  const c = await createDossier(db);
  await save([
    [a.id, declared],
    [b.id, withSiren],
  ]);
  await db("dossier")
    .where({ id: c.id })
    .update({ porteur_de_projet: (await link(b.id)).id });
  await db("dossier").whereIn("id", [a.id, b.id]).delete();
  expect(await db("personne_morale_sans_siret").pluck("siren")).toEqual(["123456789"]);
  await db("dossier").where({ id: c.id }).delete();
  expect(await count(db, "personne_morale_sans_siret")).toBe(0);
  expect(await count(db, "porteur_de_projet")).toBe(0);
});

test("deleting one of two porteurs keeps the personne morale sans SIRET the other still uses", async () => {
  const { db } = fixture;
  const dossier = await createDossier(db);
  await save([[dossier.id, declared]]);
  const { personne_morale_sans_siret } = await link(dossier.id);
  const [other] = await db("porteur_de_projet")
    .insert({ personne_morale_sans_siret })
    .returning("id");
  await db("dossier").where({ id: dossier.id }).delete();
  expect(await count(db, "personne_morale_sans_siret")).toBe(1);
  await db("porteur_de_projet").where({ id: other!.id }).delete();
  expect(await count(db, "personne_morale_sans_siret")).toBe(0);
});

test("updating a manually shared personne morale sans SIRET copies it to preserve the other dossier", async () => {
  const { db } = fixture;
  const a = await createDossier(db);
  const b = await createDossier(db);
  await save([[a.id, declared]]);
  const old = await link(a.id);
  await db("dossier").where({ id: b.id }).update({ porteur_de_projet: old.id });
  await save([[a.id, withSiren]]);
  expect((await link(a.id)).personne_morale_sans_siret).not.toBe(old.personne_morale_sans_siret);
  expect(await link(b.id)).toEqual(old);
  expect(
    await db("personne_morale_sans_siret")
      .where({ id: old.personne_morale_sans_siret })
      .first("siren"),
  ).toEqual({ siren: null });
});

test("invalid personne morale sans SIRET writes roll back the batch and cannot persist extra fields", async () => {
  const { db } = fixture;
  const a = await createDossier(db);
  const b = await createDossier(db);
  await expect(
    save([
      [a.id, declared],
      [b.id, { ...declared, siren: "123" }],
    ]),
  ).rejects.toThrow("Invalid personne morale sans SIRET");
  expect(await count(db, "personne_morale_sans_siret")).toBe(0);
  expect(await count(db, "porteur_de_projet")).toBe(0);
  await save([[a.id, { ...declared, id: 987654 } as PorteurDeProjetPersonneMoraleSansSiret]]);
  expect((await link(a.id)).personne_morale_sans_siret).not.toBe(987654);
});
