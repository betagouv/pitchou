import type { Readable } from "node:stream";
import { UploadedFichierError } from "../upload.ts";

const EXTENSION_BY_TYPE = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/gif", "gif"],
  ["image/webp", "webp"],
  ["video/mp4", "mp4"],
  ["video/webm", "webm"],
]);
const TYPE_BY_EXTENSION = new Map(
  [...EXTENSION_BY_TYPE].map(([type, extension]) => [extension, type]),
);
const FILE_NAME_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.([a-z0-9]{2,5})$/u;
const HEADER_BYTES = 4096;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const EBML_SIGNATURE = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);

export function mediaContentType(fileName: string): string | undefined {
  const match = FILE_NAME_PATTERN.exec(fileName);
  return match ? TYPE_BY_EXTENSION.get(match[1]) : undefined;
}

export function mediaExtension(contentType: string | null | undefined): string {
  const extension = EXTENSION_BY_TYPE.get(contentType ?? "");
  if (!extension) {
    throw new UploadedFichierError(
      400,
      `Type de fichier non pris en charge : ${contentType ?? "inconnu"}`,
    );
  }
  return extension;
}

export async function readMediaHeader(body: Readable): Promise<Buffer> {
  const header = Buffer.alloc(HEADER_BYTES);
  let length = 0;
  for await (const chunk of body) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.copy(header, length);
    if (length === header.length) break;
  }
  return header.subarray(0, length);
}

function isMp4(header: Buffer): boolean {
  if (header.length < 16 || header.toString("latin1", 4, 8) !== "ftyp") return false;
  const boxSize = header.readUInt32BE(0);
  if (boxSize < 16 || boxSize > header.length || boxSize % 4 !== 0) return false;
  // The major brand is followed by a version and zero or more compatible brands.
  const mp4Brand = /^(?:iso[m2-9]|mp4[12]|avc1|M4V |dash)$/u;
  for (let offset = 8; offset < boxSize; offset += 4) {
    if (offset !== 12 && mp4Brand.test(header.toString("latin1", offset, offset + 4))) return true;
  }
  return false;
}

// EBML sizes and IDs both encode their width in the first byte.
function readEbmlInteger(header: Buffer, offset: number): { width: number; value: number } | null {
  const first = header[offset];
  if (!first) return null;
  let width = 1;
  let marker = 0x80;
  while ((first & marker) === 0) {
    marker >>= 1;
    width++;
  }
  if (offset + width > header.length) return null;
  let value = first & (marker - 1);
  for (let index = 1; index < width; index++) {
    value = value * 256 + header[offset + index];
  }
  return { width, value };
}

function isWebm(header: Buffer): boolean {
  if (!header.subarray(0, 4).equals(EBML_SIGNATURE)) return false;
  const size = readEbmlInteger(header, 4);
  if (!size) return false;
  let offset = 4 + size.width;
  const end = offset + size.value;
  if (end > header.length) return false;
  while (offset < end) {
    const id = readEbmlInteger(header, offset);
    if (!id || id.width > 4) return false;
    const childSize = readEbmlInteger(header, offset + id.width);
    if (!childSize) return false;
    const start = offset + id.width + childSize.width;
    const next = start + childSize.value;
    if (next > end) return false;
    // DocType distinguishes WebM from other EBML formats such as Matroska.
    if (id.width === 2 && header.readUInt16BE(offset) === 0x4282) {
      return childSize.value === 4 && header.toString("latin1", start, next) === "webm";
    }
    offset = next;
  }
  return false;
}

/** Identifies the container from its header before accepting the declared type. */
export function matchesMediaFormat(header: Buffer, extension: string): boolean {
  switch (extension) {
    case "png":
      return (
        header.length >= 33 &&
        header.subarray(0, 8).equals(PNG_SIGNATURE) &&
        header.readUInt32BE(8) === 13 &&
        header.toString("latin1", 12, 16) === "IHDR"
      );
    case "jpg":
      return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    case "gif":
      return header.length >= 13 && /^GIF8[79]a$/u.test(header.toString("latin1", 0, 6));
    case "webp":
      return (
        header.length >= 20 &&
        header.toString("latin1", 0, 4) === "RIFF" &&
        /^WEBPVP8[ LX]$/u.test(header.toString("latin1", 8, 16))
      );
    case "mp4":
      return isMp4(header);
    case "webm":
      return isWebm(header);
    default:
      return false;
  }
}
