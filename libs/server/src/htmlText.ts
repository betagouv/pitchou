import { Parser } from "htmlparser2";

/** Extracts text for consumers that render or validate plain text. */
export function htmlToText(html: string, { decodeEntities = true } = {}): string {
  let text = "";
  const parser = new Parser(
    {
      ontext(chunk) {
        text += chunk;
      },
    },
    { decodeEntities },
  );
  parser.end(html);
  return text;
}
