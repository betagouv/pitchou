import { Readable } from "node:stream";
import { error } from "@sveltejs/kit";
import { loadFichierContent, loadStoredFichier } from "@pitchou/server/database/fichier.ts";
import { fileKey, headObject } from "@pitchou/server/objectStorage.ts";
import type File from "@pitchou/types/database/public/File.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";

export async function downloadFichierResponse(fileId: FileId): Promise<Response> {
  const fichier = await loadFichierContent(fileId);
  if (!fichier) {
    error(404, "Fichier non trouvé");
  }
  return fichierResponse(fichier);
}

export async function downloadStoredFichierResponse(
  file: Pick<File, "id" | "name" | "media_type">,
  headOnly: boolean,
): Promise<Response> {
  const mediaType = file.media_type || "application/octet-stream";
  if (headOnly) {
    const stored = await headObject(fileKey(file.id));
    if (!stored) throw new Error("Stored file not found");
    return fichierResponse({ name: file.name, media_type: mediaType, size: stored.contentLength });
  }
  const fichier = await loadStoredFichier(file);
  return fichierResponse({ ...fichier, media_type: mediaType });
}

function fichierResponse(fichier: {
  name: string;
  media_type: string | null;
  size?: number;
  body?: Readable;
}): Response {
  const name = fichier.name.toWellFormed();
  const asciiName = name
    .normalize("NFD")
    // strip diacritics
    .replaceAll(/[\u0300-\u036F]/gu, "")
    // Keep printable ASCII in the header fallback.
    .replaceAll(/[^\u0020-\u007E]/gu, "")
    .replaceAll(/["\\]/gu, "\\$&");
  const encodedName = encodeURIComponent(name).replaceAll(
    /['()*]/gu,
    (character) => `%${character.codePointAt(0)!.toString(16).toUpperCase()}`,
  );

  const headers = new Headers();
  headers.set(
    "content-disposition",
    `attachment; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
  );
  headers.set("cache-control", "private, no-store");
  headers.set("x-content-type-options", "nosniff");
  if (fichier.media_type) {
    headers.set("content-type", fichier.media_type);
  }
  if (fichier.size !== undefined) {
    headers.set("content-length", String(fichier.size));
  }

  if (!fichier.body) return new Response(null, { headers });
  const body =
    fichier.body instanceof Readable
      ? (Readable.toWeb(fichier.body) as ReadableStream)
      : (fichier.body as unknown as BodyInit);

  return new Response(body, { headers });
}
