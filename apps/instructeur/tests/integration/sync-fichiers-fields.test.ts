import { randomUUID } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import type { ChampFormulaire88444 } from "@pitchou/types/API_Pitchou.ts";
import type { DossierDS88444, DSFile } from "@pitchou/types/demarche-numerique/apiSchema.ts";
import { runImportTransaction } from "../../../../libs/worker/synchronization-ds/importTransaction.ts";
import { getPiecesJointesPetitionnaire88444 } from "../../../../libs/worker/synchronization-ds/synchronization-dossier-88444.ts";
import { db } from "../setup/db.ts";
import { readS3Body } from "../helpers/fileStorage.ts";

const fields: ChampFormulaire88444[] = ["Diagnostic écologique", "Plan des installations"];
const mapping = new Map(fields.map((field) => [field, field]));
const file: DSFile = {
  filename: "plan.ods",
  contentType: "application/vnd.oasis.opendocument.spreadsheet",
  checksum: randomUUID(),
  byteSize: "5",
  byteSizeBigInt: "5",
  createdAt: "2026-01-01",
  url: "https://example.invalid/working",
};
const expired = { ...file, url: "https://example.invalid/expired" };

afterEach(() => {
  vi.unstubAllGlobals();
});

function dossier(number: number, first: DSFile[], second: DSFile[]) {
  return {
    number,
    champs: fields.map((id, i) => ({ id, label: id, files: i === 0 ? first : second })),
    annotations: [],
  } as unknown as DossierDS88444;
}

async function download(...source: DossierDS88444[]) {
  const fetch = vi.fn(async (request: Request) =>
    request.url === expired.url ? new Response(null, { status: 403 }) : new Response("bytes"),
  );
  vi.stubGlobal("fetch", fetch);
  const { result, incomplete } = await runImportTransaction(db, (trx) =>
    getPiecesJointesPetitionnaire88444(source, mapping, fields, trx),
  );
  return { result, incomplete, fetch };
}

test.each([
  { label: "identical metadata", first: expired },
  {
    label: "equivalent OpenDocument metadata",
    first: { ...expired, contentType: "application/zip", byteSizeBigInt: "05" },
  },
])("a working URL in another field satisfies both occurrences with $label", async ({ first }) => {
  const { result, incomplete, fetch } = await download(dossier(101, [first], [file]));
  expect(incomplete).toBe(false);
  const ids = await db("file").pluck("id");
  expect(ids).toHaveLength(1);
  expect(result.get(101)).toEqual([ids[0], ids[0]]);
  expect(await readS3Body(`files/${ids[0]}`)).toBe("bytes");
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("a different filename cannot satisfy a failed download with the same checksum", async () => {
  const { result, incomplete } = await download(
    dossier(101, [expired], [{ ...file, filename: "other.ods" }]),
  );
  expect(incomplete).toBe(true);
  expect(result.get(101)).toHaveLength(1);
});

test("a working URL in another dossier cannot complete the first dossier", async () => {
  const { result, incomplete } = await download(
    dossier(101, [expired], []),
    dossier(102, [], [file]),
  );
  expect(incomplete).toBe(true);
  expect(result.has(101)).toBe(false);
  expect(result.get(102)).toHaveLength(1);
});

test("a later field can reuse a file already stored for another dossier", async () => {
  const { result, incomplete, fetch } = await download(
    dossier(101, [file], []),
    dossier(102, [], [expired]),
  );
  expect(incomplete).toBe(false);
  expect(result.get(101)).toHaveLength(1);
  expect(result.get(102)).toEqual(result.get(101));
  expect(fetch).toHaveBeenCalledOnce();
});
