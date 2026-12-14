import { beforeEach, expect, onTestFinished, test } from "vitest";
import { createSession } from "@pitchou/server/session.ts";
import { db } from "../setup/db.ts";
import { ADMIN_BASE_URL } from "../setup/integration-global.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { createDossier } from "../factories/index.ts";

let token: string;
let adminId: number;
let candidat: number;
let autre: number;

beforeEach(async () => {
  const [admin] = await db("auth_user").insert({ email: "admin@test.fr" }).returning("*");
  adminId = admin.id;
  await db("auth_permission").insert({ user_id: admin.id, permission: "admin:access" });
  token = await createSession(
    { userId: admin.id, email: admin.email, name: "Admin", idToken: null },
    db,
  );
  candidat = (await createDossier(db, { name: "Parc éolien existant" })).id;
  autre = (await createDossier(db, { name: "Autre dossier" })).id;
  await db("onagre_rapprochement_projet").insert({ onagre_projet_id: "100", nom: "Parc éolien" });
  await db("onagre_rapprochement_demande").insert([
    { onagre_demande_id: "1", onagre_projet_id: "100", reference: "2015-00001-042-001" },
    {
      onagre_demande_id: "2",
      onagre_projet_id: "100",
      reference: "2015-00001-042-002",
      statut: "liee",
      dossier_lie: candidat,
    },
  ]);
  await db("onagre_rapprochement_candidat").insert({
    onagre_projet_id: "100",
    dossier: candidat,
    raisons: ["demande_reference", "similar_name_and_department"],
    onagre_demande_ids: ["2"],
  });
});

const decide = (fields: Record<string, string>, projet = "100") =>
  fetchAuthenticated(token, `${ADMIN_BASE_URL}/rapprochement-onagre/${projet}`, {
    method: "POST",
    headers: { "x-sveltekit-action": "true" },
    body: new URLSearchParams(fields),
    redirect: "manual",
  }).then(async (response) => ({
    status: response.status,
    location: response.headers.get("location"),
    body: response.headers.get("content-type")?.includes("json") ? await response.json() : null,
  }));
const demande = (id: string) =>
  db("onagre_rapprochement_demande").where({ onagre_demande_id: id }).first();

test("an admin sees the projects to reconcile and the candidates of a project", async () => {
  const list = await fetchAuthenticated(token, `${ADMIN_BASE_URL}/rapprochement-onagre`);
  expect(list.status).toBe(200);
  const html = await list.text();
  expect(html).toContain("Parc éolien");
  expect(html).toContain("Examiner");
  const page = await fetchAuthenticated(token, `${ADMIN_BASE_URL}/rapprochement-onagre/100`);
  const detail = await page.text();
  expect(detail).toContain("Dossiers Pitchou candidats doublons");
  expect(detail).toContain("Parc éolien existant");
  expect(detail).toContain("Aucune action faite sur cette page n’a d’incidence sur Pitchou");
  expect(
    (await fetchAuthenticated(token, `${ADMIN_BASE_URL}/rapprochement-onagre/999`)).status,
  ).toBe(404);
});

test("the Onagre infos of a demande name its species from TAXREF", async () => {
  await db("espece_taxref").where({ cd_ref: "990001" }).delete();
  onTestFinished(async () => {
    await db("espece_taxref").where({ cd_ref: "990001" }).delete();
  });
  await db("espece_taxref").insert([
    { cd_nom: "990002", cd_ref: "990001", lb_nom: "Synonymus milvus" },
    { cd_nom: "990001", cd_ref: "990001", lb_nom: "Milvus milvus", nom_vern: "Milan royal" },
  ]);
  await db("onagre_rapprochement_projet").where({ onagre_projet_id: "100" }).update({
    code_projet: "2014-08-17-00001",
  });
  await db("onagre_rapprochement_demande")
    .where({ onagre_demande_id: "1" })
    .update({
      infos: JSON.stringify({ porteur: "Association des oiseaux", especes: ["990001", "990009"] }),
    });
  const data = await (
    await fetchAuthenticated(token, `${ADMIN_BASE_URL}/rapprochement-onagre/100/__data.json`)
  ).text();
  expect(data).toContain("2014-08-17-00001");
  expect(data).toContain("Association des oiseaux");
  // The accepted name wins over synonyms; an unknown reference stays readable.
  expect(data).toContain("Milan royal – Milvus milvus");
  expect(data).not.toContain("Synonymus milvus");
  expect(data).toContain("TAXREF 990009");
});

test("an admin links a demande, records no duplicate and undoes a decision", async () => {
  const dossierAvant = await db("dossier").where({ id: candidat }).first();
  expect(
    (await decide({ demande: "1", action: "lier", dossier: String(candidat) })).body.type,
  ).toBe("success");
  expect(await demande("1")).toMatchObject({
    statut: "liee",
    dossier_lie: candidat,
    decide_par: adminId,
  });
  expect(await db("dossier").where({ id: candidat }).first()).toEqual(dossierAvant);

  await decide({ demande: "2", action: "pas_de_doublon" });
  expect(await demande("2")).toMatchObject({ statut: "pas_de_doublon", dossier_lie: null });

  await decide({ demande: "1", action: "annuler" });
  expect(await demande("1")).toMatchObject({
    statut: "a_examiner",
    dossier_lie: null,
    decide_par: null,
    decide_le: null,
  });
});

test("a demande is only linked to a dossier proposed for its own project", async () => {
  const refused = await decide({ demande: "1", action: "lier", dossier: String(autre) });
  expect(refused.body).toMatchObject({ type: "failure", status: 400 });
  // A reference match found on demande 2 does not propose the dossier to demande 1.
  await db("onagre_rapprochement_candidat").insert({
    onagre_projet_id: "100",
    dossier: autre,
    raisons: ["demande_reference"],
    onagre_demande_ids: ["2"],
  });
  expect((await decide({ demande: "1", action: "lier", dossier: String(autre) })).body.type).toBe(
    "failure",
  );
  expect((await decide({ demande: "1", action: "pas_de_doublon" }, "101")).body.type).toBe(
    "failure",
  );
  expect(await demande("1")).toMatchObject({ statut: "a_examiner", dossier_lie: null });
});

test("deleting the linked dossier puts the demande back to review", async () => {
  await db("dossier").where({ id: candidat }).delete();
  const page = await fetchAuthenticated(token, `${ADMIN_BASE_URL}/rapprochement-onagre`);
  expect(await page.text()).toContain("Examiner");
  expect(await demande("2")).toMatchObject({ statut: "liee", dossier_lie: null });
});

test("a user without admin access cannot record a decision", async () => {
  await db("auth_permission").where({ user_id: adminId }).delete();
  const refused = await decide({ demande: "1", action: "pas_de_doublon" });
  expect(refused.body?.type).not.toBe("success");
  expect(refused.location ?? "").toContain("/auth/acces-refuse");
  expect(await demande("1")).toMatchObject({ statut: "a_examiner" });
});
