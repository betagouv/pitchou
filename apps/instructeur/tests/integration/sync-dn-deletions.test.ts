import { randomUUID } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { pendingDeletedDossiersQuery } from "@pitchou/server/demarche-numerique/graphQLqueries.ts";
import queryGraphQL from "@pitchou/server/demarche-numerique/queryGraphQL.ts";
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
