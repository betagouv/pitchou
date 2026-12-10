import { htmlToText } from "@pitchou/server/htmlText.ts";

const namedEntities: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
};

/** Converts the HTML fragments in BDC citations to plain text. */
export function cleanHtmlText(value: string): string {
  // Keep the citation's original spelling for malformed entities.
  return htmlToText(value, { decodeEntities: false })
    .replaceAll(
      /&(?:#(\d+)|#[xX]([\da-fA-F]+)|(nbsp|amp|quot|apos|lt|gt));/gu,
      (entity, decimal?: string, hex?: string, name?: string) => {
        if (decimal !== undefined) return decodeCodePoint(entity, Number(decimal));
        if (hex !== undefined) return decodeCodePoint(entity, parseInt(hex, 16));
        return namedEntities[name ?? ""] ?? entity;
      },
    )
    .trim();
}

function decodeCodePoint(entity: string, code: number): string {
  // Keep malformed entities visible instead of throwing or producing lone surrogates.
  if (
    !Number.isInteger(code) ||
    code < 0 ||
    code > 0x10ffff ||
    (code >= 0xd800 && code <= 0xdfff)
  ) {
    return entity;
  }
  return String.fromCodePoint(code);
}
