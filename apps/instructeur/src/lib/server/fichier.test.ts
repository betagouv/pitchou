import { Readable } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadFichierContent } from "@pitchou/server/database/fichier.ts";
import { fileKey, headObject } from "@pitchou/server/objectStorage.ts";
import { downloadFichierResponse, downloadStoredFichierResponse } from "./fichier.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";

vi.mock(import("@pitchou/server/database/fichier.ts"), () => ({
  loadFichierContent: vi.fn(),
}));
vi.mock(import("@pitchou/server/objectStorage.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  headObject: vi.fn(),
}));

const load = vi.mocked(loadFichierContent);

beforeEach(() => {
  load.mockReset();
  vi.mocked(headObject).mockReset();
});

const id = "00000000-0000-0000-0000-000000000001" as FileId;

it("uses the stored object size and encodes punctuation in attachment metadata", async () => {
  vi.mocked(headObject).mockResolvedValue({ contentLength: 7 });
  const response = await downloadStoredFichierResponse(
    { id, name: 'L\'avis "final".pdf', media_type: null },
    true,
  );
  expect(headObject).toHaveBeenCalledExactlyOnceWith(fileKey(id));
  expect(response.headers.get("content-type")).toBe("application/octet-stream");
  expect(response.headers.get("content-length")).toBe("7");
  expect(response.headers.get("content-disposition")).toBe(
    'attachment; filename="L\'avis \\"final\\".pdf"; filename*=UTF-8\'\'L%27avis%20%22final%22.pdf',
  );
  expect(response.body).toBeNull();
});

describe("downloadFichierResponse", () => {
  it("throws a 404 SvelteKit error when the fichier is not found", async () => {
    load.mockResolvedValue(null);
    await expect(downloadFichierResponse(id)).rejects.toMatchObject({ status: 404 });
  });

  it("returns body and content-length for S3 files", async () => {
    const bytes = Buffer.from("hello world");
    const body = Readable.from([bytes]);
    load.mockResolvedValue({
      name: "doc.pdf",
      media_type: "application/pdf",
      body,
      size: bytes.byteLength,
    });

    const res = await downloadFichierResponse(id);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-length")).toBe(String(bytes.byteLength));
    const buf = Buffer.from(await res.arrayBuffer());
    expect(buf.equals(bytes)).toBe(true);
  });

  it("streams Readable bodies via Readable.toWeb", async () => {
    const body = Readable.from([Buffer.from("abc"), Buffer.from("def")]);
    load.mockResolvedValue({
      name: "stream.bin",
      media_type: "application/octet-stream",
      body,
      size: 6,
    });

    const res = await downloadFichierResponse(id);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-length")).toBe("6");
    const text = await res.text();
    expect(text).toBe("abcdef");
  });

  it("emits a single content-disposition header with ASCII filename and RFC5987 filename*", async () => {
    load.mockResolvedValue({
      name: "été 2025.pdf",
      media_type: "application/pdf",
      body: Readable.from([Buffer.from("x")]),
      size: 1,
    });
    const res = await downloadFichierResponse(id);
    const cd = res.headers.get("content-disposition") ?? "";

    // No comma between two attachment= directives — undici joins repeated headers with ", ".
    expect(cd).not.toMatch(/,\s*attachment/iu);
    expect(cd).toMatch(/^attachment;/iu);
    // Diacritics stripped in the ASCII filename.
    expect(cd).toMatch(/filename="ete 2025\.pdf"/u);
    // Original name encoded in filename*.
    expect(cd).toMatch(/filename\*=UTF-8''/u);
    expect(cd).toContain(encodeURI("été 2025.pdf"));
  });

  it.each(["\u0000", "\t", "\r", "\n", "\u007F", "🐦", "\uD800"])(
    "removes non-printable or non-ASCII %j from the filename fallback",
    async (character) => {
      const name = `été${character}.pdf`;
      load.mockResolvedValue({ name, media_type: null, body: Readable.from([Buffer.from("x")]) });

      const response = await downloadFichierResponse(id);

      expect(response.headers.get("content-disposition")).toBe(
        `attachment; filename="ete.pdf"; filename*=UTF-8''${encodeURI(name.toWellFormed())}`,
      );
      expect(await response.text()).toBe("x");
    },
  );

  it("omits content-length when taille is undefined (unknown size stream)", async () => {
    load.mockResolvedValue({
      name: "doc.pdf",
      media_type: "application/pdf",
      body: Readable.from([Buffer.from("x")]),
    });
    const res = await downloadFichierResponse(id);
    expect(res.headers.get("content-length")).toBeNull();
    await res.text();
  });

  it("keeps punctuation inside the filename parameters of a private download", async () => {
    const name = 'avis "final"; d\'été (A)*.pdf';
    load.mockResolvedValue({
      name,
      media_type: null,
      body: Readable.from([Buffer.from("document")]),
    });

    const response = await downloadFichierResponse(id);
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="avis \\"final\\"; d\'ete (A)*.pdf"; ' +
        "filename*=UTF-8''avis%20%22final%22%3B%20d%27%C3%A9t%C3%A9%20%28A%29%2A.pdf",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await response.text()).toBe("document");
  });
});
