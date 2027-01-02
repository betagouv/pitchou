import { randomUUID } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { attachmentField, dossier, recentDossier, setup } from "./sync-dn-retry.testHelpers.ts";
import { runSynchronization } from "../../../../libs/worker/sync-demarche-numerique/run.ts";
import { readS3Body } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";

vi.mock("@pitchou/server/database/connection.ts", () => ({
  get directDatabaseConnection() {
    return db;
  },
  closeDatabaseConnection: async () => {},
}));
vi.mock("@pitchou/server/dossierNotificationEmails.ts", () => ({
  dispatchArrivalEmailsAfterCommit: vi.fn(),
}));
vi.mock("@pitchou/server/demarche-numerique/queryGraphQL.ts", async (original) => ({
  ...(await original<typeof import("@pitchou/server/demarche-numerique/queryGraphQL.ts")>()),
  default: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const scheduled = ["--IdSchemaDS", "derogation-especes-protegees"];
const state = () =>
  db("demarche_numerique_synchronization_state").where({ demarche_number: 88444 }).first();
const results = () => db("demarche_numerique_88444_synchronization_result");

test("a scheduled import retries a missed file outside the window with a fresh URL exactly once", async () => {
  const { source, lookups, fetch } = setup();
  await db("demarche_numerique_synchronization_state").insert({
    demarche_number: 88444,
    scheduled_checkpoint: new Date("2026-01-01"),
  });
  expect(await runSynchronization(scheduled)).toBe(1);
  expect(await db("decision_administrative")).toHaveLength(0);
  expect((await state()).scheduled_checkpoint > new Date(source.dateDerniereModification)).toBe(
    true,
  );
  await db("dossier").update({ name: "Newer project name" });
  source.motivationAttachment.url = "https://example.invalid/fresh";
  expect(await runSynchronization(scheduled)).toBe(0);
  expect(lookups).toEqual([101]);
  expect(await db("dossier").pluck("name")).toEqual(["Newer project name"]);
  const [decision] = await db("decision_administrative");
  expect(await readS3Body("files/" + decision.fichier)).toBe("%PDF");
  expect(await runSynchronization(scheduled)).toBe(0);
  expect(lookups).toEqual([101]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await db("decision_administrative")).toHaveLength(1);
  expect(await results().where({ success: true })).toHaveLength(1);
  expect((await state()).pending_dossier_numbers).toEqual([]);
});

const manual = [...scheduled, "--lastModified", "2026-01-01"];

test("a manual import queues misses and a narrower run cannot hide them or advance discovery", async () => {
  const { source, lookups } = setup();
  expect(await runSynchronization(manual)).toBe(1);
  const initial = await state();
  expect(initial.pending_dossier_numbers).toEqual([101]);
  expect(await runSynchronization([...scheduled, "--lastModified", "2026-02-01"])).toBe(0);
  expect(await state()).toEqual(initial);
  expect(await results().where({ success: true })).toHaveLength(0);
  source.motivationAttachment.url = "https://example.invalid/fresh";
  expect(await runSynchronization(manual)).toBe(0);
  expect(await state()).toEqual({ ...initial, pending_dossier_numbers: [] });
  expect(lookups).toEqual([]);
  expect(await db("decision_administrative")).toHaveLength(1);
});

test("a failed lookup leaves other updates available and deletion cancels the retry", async () => {
  const { recent, lookups, lookup, deleted, source } = setup();
  expect(await runSynchronization(manual)).toBe(1);
  recent.push(recentDossier());
  lookup.mockRejectedValueOnce(new Error("private DN details"));
  expect(await runSynchronization(scheduled)).toBe(1);
  expect((await state()).pending_dossier_numbers).toEqual([101]);
  expect(await db("decision_administrative")).toHaveLength(1);
  lookup.mockResolvedValueOnce({ dossier: { ...source, traitements: [] } });
  expect(await runSynchronization(scheduled)).toBe(1);
  expect((await state()).pending_dossier_numbers).toEqual([101]);
  deleted.push({ number: 101 });
  expect(await runSynchronization(scheduled)).toBe(0);
  expect(lookups).toEqual([101, 101]);
  expect((await state()).pending_dossier_numbers).toEqual([]);
  expect(await db("dossier").pluck("demarche_numerique_number")).toEqual(["102"]);
});

test("an incomplete file response cannot remove an existing attachment or block recent imports", async () => {
  const { source, lookup, recent } = setup();
  const field = attachmentField("Diagnostic écologique");
  const file = {
    ...source.motivationAttachment,
    filename: "kept.pdf",
    url: "https://example.invalid/fresh",
  };
  const attachment = { ...field, files: [file] };
  source.champs.push(attachment);
  expect(await runSynchronization(manual)).toBe(1);
  recent.push(recentDossier());
  lookup.mockResolvedValueOnce({ dossier: { ...source, champs: [field] } });
  expect(await runSynchronization(scheduled)).toBe(1);
  expect((await state()).pending_dossier_numbers).toEqual([101]);
  expect(await db("decision_administrative")).toHaveLength(1);
  const [edge] = await db("edge_dossier__fichier_pieces_jointes_petitionnaire");
  expect(await readS3Body("files/" + edge.fichier)).toBe("%PDF");
});

test("a recent version supersedes the queued lookup and a second file failure stays queued", async () => {
  const { source, lookups } = setup();
  expect(await runSynchronization(manual)).toBe(1);
  expect(await runSynchronization(scheduled)).toBe(1);
  expect((await state()).pending_dossier_numbers).toEqual([101]);
  source.dateDerniereModification = new Date().toISOString();
  source.motivationAttachment.url = "https://example.invalid/fresh";
  expect(await runSynchronization(scheduled)).toBe(0);
  expect(lookups).toEqual([101]);
  expect((await state()).pending_dossier_numbers).toEqual([]);
});

test("a mismatched dossier cannot replace the original or clear its retry", async () => {
  const { lookup, source, fetch } = setup();
  expect(await runSynchronization(manual)).toBe(1);
  for (const change of [{ id: randomUUID() }, { number: 102 }, { demarche: { number: 123 } }]) {
    lookup.mockResolvedValueOnce({ dossier: { ...source, ...change } });
    expect(await runSynchronization(scheduled)).toBe(1);
    expect((await state()).pending_dossier_numbers).toEqual([101]);
  }
  expect(fetch).toHaveBeenCalledOnce();
  expect(await db("dossier").pluck("demarche_numerique_id")).toEqual([source.id]);
});

test("failed lookups rotate so a full batch cannot block the next dossier", async () => {
  const { recent, lookups, lookup } = setup();
  for (let i = 102; i <= 121; i++) recent.push(dossier(i));
  expect(await runSynchronization(manual)).toBe(1);
  lookup.mockRejectedValue(new Error("DN unavailable"));
  expect(await runSynchronization(scheduled)).toBe(1);
  expect(lookups).toEqual(recent.slice(0, 20).map((d) => d.number));
  expect((await state()).pending_dossier_numbers[0]).toBe(121);
  expect(await runSynchronization(scheduled)).toBe(1);
  expect(lookups[20]).toBe(121);
});

test.each([
  "Diagnostic écologique",
  "Déposez ici le fichier téléchargé après remplissage sur https://pitchou.beta.gouv.fr/saisie-especes",
])("recovering an initial file leaves followers' review state unchanged for %s", async (label) => {
  const { source } = setup();
  const file = { ...source.motivationAttachment, filename: "private.pdf", checksum: randomUUID() };
  source.motivationAttachment.url = "https://example.invalid/fresh";
  const files = [file];
  const attachment = { ...attachmentField(label), files };
  source.champs.push(attachment);
  expect(await runSynchronization(manual)).toBe(1);
  const initial = (await state()).pending_initial_files;
  expect(initial[101]).toHaveLength(1);
  expect(JSON.stringify(initial)).not.toContain("private");
  const [id] = await db("dossier").pluck("id");
  const [user] = await db("auth_user").insert({ email: "follower@example.test" }).returning("id");
  await db("edge_personne_follows_dossier").insert({ dossier: id, personne: user.id });
  await db("notification")
    .where({ dossier: id, personne: user.id })
    .update({ viewed: true, arrival_viewed: true });
  file.createdAt = "2026-01-03";
  file.url = "https://example.invalid/fresh";
  expect(await runSynchronization(scheduled)).toBe(0);
  expect((await state()).pending_initial_files).toEqual({});
  expect(
    await db("notification").where({ dossier: id, personne: user.id, viewed: false }),
  ).toHaveLength(0);
  const changes = () =>
    db("action_dossier").where({ dossier: id }).whereRaw("data->>'notification' = 'true'");
  expect(await changes()).toHaveLength(0);
  if (label === "Diagnostic écologique") {
    expect(
      await db("edge_dossier__fichier_pieces_jointes_petitionnaire").where({ dossier: id }),
    ).toHaveLength(1);
  } else expect((await db("dossier").first()).especes_impactees).toBeTruthy();
  files[0] = { ...file, checksum: randomUUID(), filename: "changed.pdf" };
  source.dateDerniereModification = new Date().toISOString();
  expect(await runSynchronization(scheduled)).toBe(0);
  expect((await changes()).length).toBeGreaterThan(0);
});
