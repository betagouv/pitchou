import { randomUUID } from "node:crypto";
import { expect, onTestFinished, test, vi } from "vitest";
import { getRecentlyUpdatedDossiers } from "@pitchou/server/demarche-numerique/getRecentlyUpdatedDossiers.ts";
import type { DossierDemarcheNumerique88444 } from "@pitchou/types/demarche-numerique/Demarche88444.ts";
import schema from "../../../../data/demarche-numerique/schema-DS/derogation-especes-protegees.json" with { type: "json" };
import { synchronizeDemarcheNumerique } from "../../../../libs/worker/synchronization-ds/synchronizeDemarcheNumerique.ts";
import { createDossier, createFichierS3 } from "../factories/index.ts";
import { readS3Body, s3HasKey } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";
import { getTestS3 } from "../setup/s3.ts";

vi.mock("@pitchou/server/demarche-numerique/getAllDeletedDossiers.ts", () => ({
  default: async () => [],
}));
vi.mock("@pitchou/server/demarche-numerique/getRecentlyUpdatedDossiers.ts", () => ({
  getRecentlyUpdatedDossiers: vi.fn(),
}));

const fields = new Map(schema.revision.champDescriptors.map(({ label, id }) => [label, id])) as Map<
  keyof DossierDemarcheNumerique88444,
  string
>;
const content = "%PDF-1.4 complete decision";

async function setup() {
  const file = {
    filename: "decision.pdf",
    contentType: "application/pdf",
    checksum: randomUUID(),
    byteSizeBigInt: String(content.length),
    createdAt: "2026-01-01",
    url: "https://example.invalid/decision",
  };
  const source = {
    id: randomUUID(),
    number: 101,
    dateDepot: "2026-01-01",
    demandeur: { nom: "Test", prenom: "Alex", email: "alex@example.test" },
    usager: { email: "alex@example.test" },
    champs: [{ id: fields.get("Le demandeur est…"), stringValue: "une personne physique" }],
    messages: [],
    annotations: [],
    traitements: [{ state: "accepte", dateTraitement: "2026-02-01" }],
    motivationAttachment: file,
  };
  vi.mocked(getRecentlyUpdatedDossiers).mockResolvedValue([source]);
  const fetch = vi.fn(async () => new Response(content));
  vi.stubGlobal("fetch", fetch);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const sync = () =>
    db.transaction((transaction) =>
      synchronizeDemarcheNumerique({
        transaction,
        apiToken: "test",
        demarcheNumber: 88444,
        lastModified: new Date(),
        pitchouKeyToChampDS: fields,
        pitchouKeyToAnnotationDS: new Map(),
      }),
    );
  const store = async (bytes: string) => {
    const stored = await createFichierS3(db, await getTestS3(), {
      name: file.filename,
      bytes: Buffer.from(bytes),
    });
    await db("file")
      .where({ id: stored.id })
      .update({ demarche_numerique_checksum: file.checksum });
    return stored;
  };
  const old = await store(content.slice(0, 4));
  const { id: dossier } = await createDossier(db, {
    demarche_numerique_id: source.id,
    demarche_numerique_number: String(source.number),
  });
  const [original] = await db("decision_administrative")
    .insert({
      dossier,
      fichier: old.id,
      number: "AP-42",
      type: "Arrêté modification",
      signature_date: "2026-02-03",
      obligations_end_date: "2028-02-03",
    })
    .returning("*");
  const decisions = () => db("decision_administrative").where({ dossier });
  return { source, file, fetch, sync, store, old, original, decisions };
}

test("a short retry keeps the original decision, then a complete download only replaces its file", async () => {
  const { fetch, sync, old, original, decisions } = await setup();
  fetch.mockResolvedValueOnce(new Response("short"));
  await sync();
  expect(fetch).toHaveBeenCalledOnce();
  expect(await decisions()).toEqual([original]);
  expect(await s3HasKey(old.key)).toBe(true);
  const actionIds = () =>
    db("action_dossier").where({ dossier: original.dossier }).orderBy("id").pluck("id");
  const actions = await actionIds();

  await sync();
  const [repaired] = await decisions();
  expect(repaired.fichier).not.toBe(old.id);
  expect(await readS3Body(`files/${repaired.fichier}`)).toBe(content);
  await expect.poll(() => s3HasKey(old.key)).toBe(false);
  await sync();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await decisions()).toEqual([{ ...original, fichier: repaired.fichier }]);
  expect(await actionIds()).toEqual(actions);
});

test("reuses a complete copy without changing another dossier sharing the short one", async () => {
  const { fetch, sync, old, original, decisions, store } = await setup();
  const other = await createDossier(db);
  await db("decision_administrative").insert({ dossier: other.id, fichier: old.id });
  const complete = await store(content);
  await sync();
  expect(fetch).not.toHaveBeenCalled();
  expect(await decisions()).toEqual([{ ...original, fichier: complete.id }]);
  expect(await db("decision_administrative").where({ dossier: other.id }).pluck("fichier")).toEqual(
    [old.id],
  );
  expect(await s3HasKey(old.key)).toBe(true);
});

test("keeps a file newly linked as an attachment in the same synchronization", async () => {
  const { source, file, sync, old, original } = await setup();
  const label = "Diagnostic écologique";
  const attachment = { ...file, byteSizeBigInt: String(old.bytes.length) };
  vi.mocked(getRecentlyUpdatedDossiers).mockResolvedValue([
    {
      ...source,
      champs: [...source.champs, { id: fields.get(label), label, files: [attachment] }],
    },
  ]);
  await sync();
  expect((await db("decision_administrative").where({ id: original.id }).first()).fichier).not.toBe(
    old.id,
  );
  expect(
    await db("edge_dossier__fichier_pieces_jointes_petitionnaire")
      .where({ dossier: original.dossier })
      .pluck("fichier"),
  ).toEqual([old.id]);
  expect(await s3HasKey(old.key)).toBe(true);
});

test.each([
  { checksum: randomUUID() },
  { filename: "other.pdf" },
  { contentType: "application/octet-stream" },
])("a different DN file (%j) still creates a separate decision once", async (change) => {
  const { file, sync, original, decisions } = await setup();
  Object.assign(file, change);
  await sync();
  await sync();
  expect(await decisions()).toEqual(
    expect.arrayContaining([original, expect.objectContaining({ type: "Arrêté dérogation" })]),
  );
  expect(await decisions()).toHaveLength(2);
});
