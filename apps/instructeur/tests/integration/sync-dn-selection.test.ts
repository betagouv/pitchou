import { randomUUID } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { pendingDeletedDossiersQuery } from "@pitchou/server/demarche-numerique/graphQLqueries.ts";
import queryGraphQL from "@pitchou/server/demarche-numerique/queryGraphQL.ts";
import { fileKey, listObjectMetadata } from "@pitchou/server/objectStorage.ts";
import type { DossierDemarcheNumerique88444 } from "@pitchou/types/demarche-numerique/Demarche88444.ts";
import schema from "../../../../data/demarche-numerique/schema-DS/derogation-especes-protegees.json" with { type: "json" };
import { synchronizeDemarcheNumerique } from "../../../../libs/worker/synchronization-ds/synchronizeDemarcheNumerique.ts";
import { createDossier } from "../factories/dossier.ts";
import { db } from "../setup/db.ts";

vi.mock("@pitchou/server/demarche-numerique/queryGraphQL.ts", () => ({ default: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
});

const fields = new Map(schema.revision.champDescriptors.map(({ label, id }) => [label, id])) as Map<
  keyof DossierDemarcheNumerique88444,
  string
>;

function source(number: number) {
  return {
    id: randomUUID(),
    number,
    dateDepot: "2026-01-01",
    demandeur: { nom: "Test", prenom: "Alex", email: "alex@example.test" },
    champs: [{ id: fields.get("Le demandeur est…"), stringValue: "une personne physique" }],
    messages: [],
    annotations: [],
    traitements: [{ state: "accepte", dateTraitement: "2026-02-01" }],
    motivationAttachment: {
      filename: "decision.pdf",
      contentType: "application/pdf",
      checksum: randomUUID(),
      byteSizeBigInt: "4",
      createdAt: "2026-01-01",
      url: "https://example.invalid/decision",
    },
  };
}

function sync() {
  return db.transaction((transaction) =>
    synchronizeDemarcheNumerique({
      transaction,
      apiToken: "test",
      demarcheNumber: 88444,
      lastModified: new Date(),
      pitchouKeyToChampDS: fields,
      pitchouKeyToAnnotationDS: new Map(),
    }),
  );
}

test("deleted and pending deletion dossiers skip file imports without blocking active dossiers", async () => {
  const deleted = source(101);
  const pending = source(102);
  const active = { ...source(103), motivationAttachment: null };
  await createDossier(db, { demarche_numerique_id: deleted.id, demarche_numerique_number: "101" });
  const pageInfo = { hasNextPage: false, hasPreviousPage: false };
  vi.mocked(queryGraphQL).mockResolvedValue({
    demarche: {
      dossiers: { nodes: [deleted, pending, active], pageInfo },
      deletedDossiers: { nodes: [{ number: 101 }], pageInfo },
      pendingDeletedDossiers: { nodes: [{ number: 102 }], pageInfo },
    },
  });
  const fetch = vi.fn(async () => new Response("%PDF"));
  vi.stubGlobal("fetch", fetch);

  await sync();
  expect(fetch).not.toHaveBeenCalled();
  expect(await db("dossier").pluck("demarche_numerique_number")).toEqual(["103"]);
  expect(await db("file")).toHaveLength(0);
});

test("a failed deletion lookup stops the sync before any file downloads", async () => {
  vi.mocked(queryGraphQL).mockImplementation(async (_token, query) => {
    if (query === pendingDeletedDossiersQuery) throw new Error("DN unavailable");
    return {
      demarche: {
        dossiers: { nodes: [source(101)], pageInfo: { hasPreviousPage: false } },
        deletedDossiers: { nodes: [], pageInfo: { hasNextPage: false } },
      },
    };
  });
  const fetch = vi.fn(async () => new Response("%PDF"));
  vi.stubGlobal("fetch", fetch);
  await expect(sync()).rejects.toThrow("DN unavailable");
  expect(fetch).not.toHaveBeenCalled();
  expect(await db("dossier")).toHaveLength(0);
});

test.each([
  { preferredFirst: true, otherDate: "2026-03-01T10:00:00+01:00" },
  { preferredFirst: false, otherDate: "2026-03-01T10:00:00+01:00" },
  { preferredFirst: true, otherDate: "invalid" },
  { preferredFirst: false, otherDate: "2026-03-01T09:30:00Z" },
])(
  "overlapping pages import one dossier version (preferred fetched first: $preferredFirst, other date: $otherDate)",
  async ({ preferredFirst, otherDate }) => {
    const old = { ...source(101), dateDerniereModification: otherDate };
    const latest = {
      ...old,
      dateDerniereModification: "2026-03-01T09:30:00Z",
      motivationAttachment: null,
      champs: [
        ...old.champs,
        {
          id: fields.get("Nom du projet premettant de l'identifier clairement"),
          stringValue: "Latest",
        },
      ],
    };
    const other = { ...source(102), motivationAttachment: null };
    const empty = { nodes: [], pageInfo: { hasNextPage: false } };
    vi.mocked(queryGraphQL).mockImplementation(async (_token, _query, { before }) => ({
      demarche: {
        dossiers: before
          ? { nodes: [preferredFirst ? old : latest], pageInfo: { hasPreviousPage: false } }
          : {
              nodes: [preferredFirst ? latest : old, other],
              pageInfo: { hasPreviousPage: true, startCursor: "previous" },
            },
        deletedDossiers: empty,
        pendingDeletedDossiers: empty,
      },
    }));
    const fetch = vi.fn(async () => new Response("%PDF"));
    vi.stubGlobal("fetch", fetch);

    await sync();
    const initialActions = await db("action_dossier").orderBy("id").pluck("id");
    await sync();
    expect(fetch).not.toHaveBeenCalled();
    const rows = await db("dossier").orderBy("demarche_numerique_number");
    expect(rows).toMatchObject([
      { demarche_numerique_number: "101", name: "Latest" },
      { demarche_numerique_number: "102" },
    ]);
    expect(await db("evenement_phase_dossier").where({ dossier: rows[0].id })).toHaveLength(1);
    expect(await db("action_dossier").orderBy("id").pluck("id")).toEqual(initialActions);
  },
);

test("conflicting IDs for the same DN number stop the import before downloads", async () => {
  const pageInfo = { hasNextPage: false, hasPreviousPage: false };
  vi.mocked(queryGraphQL).mockResolvedValue({
    demarche: {
      dossiers: { nodes: [source(101), source(101)], pageInfo },
      deletedDossiers: { nodes: [], pageInfo },
      pendingDeletedDossiers: { nodes: [], pageInfo },
    },
  });
  const fetch = vi.fn(async () => new Response("%PDF"));
  vi.stubGlobal("fetch", fetch);

  await expect(sync()).rejects.toThrow("Identifiants incompatibles");
  expect(fetch).not.toHaveBeenCalled();
  expect(await db("dossier")).toHaveLength(0);
});

test("a rejected file insert does not roll back other DN imports", async () => {
  const invalid = source(102);
  // Exceed the file.name column length so PostgreSQL rejects this insert.
  invalid.motivationAttachment.filename = "x".repeat(256);
  const nodes = [source(101), invalid, source(103)];
  const pageInfo = { hasNextPage: false, hasPreviousPage: false };
  vi.mocked(queryGraphQL).mockResolvedValue({
    demarche: {
      dossiers: { nodes, pageInfo },
      deletedDossiers: { nodes: [], pageInfo },
      pendingDeletedDossiers: { nodes: [], pageInfo },
    },
  });
  const fetch = vi.fn(async () => new Response("%PDF"));
  vi.stubGlobal("fetch", fetch);
  const decisions = () =>
    db("decision_administrative as a")
      .join("dossier as d", "d.id", "a.dossier")
      .orderBy("d.demarche_numerique_number")
      .pluck("d.demarche_numerique_number");

  await sync();
  expect(await db("dossier")).toHaveLength(3);
  const keys = (await db("file").pluck("id")).map(fileKey);
  expect(keys).toHaveLength(2);
  const objects = await listObjectMetadata("files/");
  expect(objects.map(({ key }) => key).sort()).toEqual(keys.sort());
  expect(await decisions()).toEqual(["101", "103"]);

  invalid.motivationAttachment.filename = "corrected.pdf";
  await sync();
  expect(await decisions()).toEqual(["101", "102", "103"]);
  expect(await db("file")).toHaveLength(3);
  expect(fetch).toHaveBeenCalledTimes(4);
});
