import { randomUUID } from "node:crypto";
import { vi } from "vitest";
import queryGraphQL from "@pitchou/server/demarche-numerique/queryGraphQL.ts";
import schema from "../../../../data/demarche-numerique/schema-DS/derogation-especes-protegees.json" with { type: "json" };

export function attachmentField(label: string) {
  const { id } = schema.revision.champDescriptors.find((d) => d.label === label)!;
  return { id, label, __typename: "PieceJustificativeChamp", stringValue: "" };
}

export function recentDossier() {
  const next = dossier(102);
  next.dateDerniereModification = new Date().toISOString();
  next.motivationAttachment.url = "https://example.invalid/fresh";
  return next;
}

export function dossier(number: number) {
  const field = schema.revision.champDescriptors.find(
    ({ label }) => label === "Le demandeur est…",
  )!;
  return {
    id: randomUUID(),
    number,
    demarche: { number: 88444 },
    dateDepot: "2026-01-01",
    dateDerniereModification: "2026-01-02T00:01:00Z",
    demandeur: { nom: "Test", prenom: "Alex", email: "alex@example.test" },
    champs: [
      {
        id: field.id,
        label: field.label,
        __typename: "DropDownListChamp",
        stringValue: "une personne physique",
      },
    ],
    messages: [],
    annotations: [],
    traitements: [{ state: "accepte", dateTraitement: "2026-01-02" }],
    motivationAttachment: {
      filename: "decision.pdf",
      contentType: "application/pdf",
      checksum: randomUUID(),
      byteSizeBigInt: "4",
      createdAt: "2026-01-02",
      url: "https://example.invalid/first",
    },
  };
}

export function setup() {
  vi.stubEnv("DATABASE_URL", "postgresql://unused");
  vi.stubEnv("DEMARCHE_SIMPLIFIEE_API_TOKEN", "test");
  const source = dossier(101);
  const lookups: number[] = [];
  const lookup = vi.fn(async () => ({ dossier: source }));
  const deleted: { number: number }[] = [];
  const recent = [source];
  vi.mocked(queryGraphQL).mockImplementation(async (_token, _query, variables) => {
    if (variables.number !== undefined) {
      lookups.push(variables.number);
      return lookup();
    }
    const pageInfo = { hasNextPage: false, hasPreviousPage: false };
    return {
      demarche: {
        dossiers: {
          nodes: recent.filter(
            (d) => new Date(d.dateDerniereModification) >= new Date(variables.updatedSince),
          ),
          pageInfo,
        },
        deletedDossiers: { nodes: [], pageInfo },
        pendingDeletedDossiers: { nodes: deleted, pageInfo },
      },
    };
  });
  const fetch = vi.fn(
    async (request: Request) => new Response(request.url.endsWith("/first") ? "bad" : "%PDF"),
  );
  vi.stubGlobal("fetch", fetch);
  return { source, lookups, deleted, recent, fetch, lookup };
}
