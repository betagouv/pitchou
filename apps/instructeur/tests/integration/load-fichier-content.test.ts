import { Readable } from "node:stream";
import { expect, test } from "vitest";
import { db } from "../setup/db.ts";
import { getTestS3 } from "../setup/s3.ts";
import { createFichierS3 } from "../factories/fichier.ts";
import { loadFichierContent } from "@pitchou/server/database/fichier.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";

async function readToBuffer(body: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of body as AsyncIterable<Buffer | Uint8Array>) {
    chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
  }
  return Buffer.concat(chunks);
}

test.each(["bytes living on S3", ""])(
  "loadFichierContent préserve le contenu et la taille de %j",
  async (value) => {
    const s3 = await getTestS3();
    const bytes = Buffer.from(value);
    const fichier = await createFichierS3(db, s3, { name: "s3.pdf", bytes });
    // Imported metadata may disagree with the object that will actually be streamed.
    await db("file").where({ id: fichier.id }).update({ size: "1200" });

    const content = await loadFichierContent(fichier.id, db);

    expect(content).not.toBeNull();
    expect(content!.name).toBe("s3.pdf");
    expect(content!.media_type).toBe("application/pdf");
    expect(content!.body).toBeInstanceOf(Readable);
    expect((await readToBuffer(content!.body)).equals(bytes)).toBe(true);
    expect(content!.size).toBe(bytes.byteLength);
  },
);

test("loadFichierContent renvoie null pour un fichier inexistant", async () => {
  const result = await loadFichierContent("00000000-0000-0000-0000-000000000000" as FileId, db);
  expect(result).toBeNull();
});
