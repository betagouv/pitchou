import { afterEach, expect, test, vi } from "vitest";

vi.mock(import("#lib/dossier/dossier.ts"), () => ({
  especesImpacteesFromFichierOdsArrayBuffer: vi.fn(),
}));

import { especesImpacteesFromFichierOdsArrayBuffer } from "#lib/dossier/dossier.ts";
import { anomaliesFichierEspeces } from "./anomaliesFichierEspeces.ts";

import type { DossierFull } from "@pitchou/types/API_Pitchou.ts";

const parse = vi.mocked(especesImpacteesFromFichierOdsArrayBuffer);
const limit = 20 * 1024 * 1024;

afterEach(() => {
  vi.unstubAllGlobals();
  parse.mockReset();
});

function dossierWithFichier(name: string): DossierFull {
  return {
    especesImpactees: {
      sourceFile: { name, media_type: null, url: "https://example.org/fichier" },
      impacts: [],
    },
  } as unknown as DossierFull;
}

test("reports an anomaly instead of rejecting when the file is neither .ods nor .xlsx", async () => {
  const anomalies = await anomaliesFichierEspeces(dossierWithFichier("especes-impactees.pdf"));

  expect(anomalies).toEqual([
    {
      message:
        "le fichier « especes-impactees.pdf » n’est ni un .ods ni un .xlsx : il n’a pas pu être lu",
    },
  ]);
  expect(especesImpacteesFromFichierOdsArrayBuffer).not.toHaveBeenCalled();
});

test("returns nothing when the dossier has no espèces impactées file", () => {
  const dossier = {
    especesImpactees: { sourceFile: undefined, impacts: [] },
  } as unknown as DossierFull;

  expect(anomaliesFichierEspeces(dossier)).toBe(undefined);
});

function mockDownload(chunks: Uint8Array[], headers: HeadersInit = {}) {
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunk = chunks.shift();
        if (chunk) controller.enqueue(chunk);
        else controller.close();
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { headers })));
  return cancel;
}

test("passes only the downloaded bytes in order and returns the parser's anomalies", async () => {
  const anomalies = [{ message: "Feuille manquante" }];
  parse.mockResolvedValue({
    impactEspece: { oiseau: [], flore: [], "faune non-oiseau": [] },
    anomalies,
  });
  mockDownload([Uint8Array.of(1, 2), Uint8Array.of(3)]);

  expect(await anomaliesFichierEspeces(dossierWithFichier("especes.ods"))).toEqual(anomalies);
  expect(new Uint8Array(parse.mock.calls[0][0])).toEqual(Uint8Array.of(1, 2, 3));
});

test("accepts exactly 20 MiB", async () => {
  parse.mockResolvedValue({
    impactEspece: { oiseau: [], flore: [], "faune non-oiseau": [] },
    anomalies: [],
  });
  mockDownload([new Uint8Array(limit)], { "Content-Length": String(limit) });
  expect(await anomaliesFichierEspeces(dossierWithFichier("especes.xlsx"))).toEqual([]);
  expect(parse.mock.calls[0][0].byteLength).toBe(limit);
});

test("cancels a declared oversized response before reading any bytes", async () => {
  const chunks = [Uint8Array.of(1)];
  const cancel = mockDownload(chunks, { "Content-Length": String(limit + 1) });

  const anomalies = await anomaliesFichierEspeces(dossierWithFichier("especes.xlsx"));
  expect(anomalies?.[0].message).toContain("20 Mo");
  expect(anomalies?.[0].message).toContain(
    "télécharger le fichier original pour le vérifier manuellement",
  );
  expect(chunks).toHaveLength(1);
  expect(cancel).toHaveBeenCalledOnce();
  expect(parse).not.toHaveBeenCalled();
});

test.each([undefined, "10"])(
  "stops a stream over 20 MiB with Content-Length %s",
  async (length) => {
    const cancel = mockDownload(
      [new Uint8Array(limit), Uint8Array.of(1)],
      length ? { "Content-Length": length } : {},
    );
    const anomalies = await anomaliesFichierEspeces(dossierWithFichier("especes.xlsx"));
    expect(anomalies?.[0].message).toContain("20 Mo");
    expect(cancel).toHaveBeenCalledOnce();
    expect(parse).not.toHaveBeenCalled();
  },
);

test.each([403, 404, 204])("reports an unavailable spreadsheet for HTTP %i", async (status) => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(status === 204 ? null : "error", { status })),
  );
  const anomalies = await anomaliesFichierEspeces(dossierWithFichier("especes.ods"));
  expect(anomalies?.[0].message).toContain("indisponible");
  expect(parse).not.toHaveBeenCalled();
});

test("reports a broken stream without parsing partial content", async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.of(1));
    },
    pull(controller) {
      controller.error(new TypeError("disconnected"));
    },
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
  const anomalies = await anomaliesFichierEspeces(dossierWithFichier("especes.ods"));
  expect(anomalies?.[0].message).toContain("indisponible");
  expect(parse).not.toHaveBeenCalled();
});
