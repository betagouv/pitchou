import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import sanitizeHtml from "sanitize-html";

import {
  matchesMediaFormat,
  mediaContentType,
  mediaExtension,
  readMediaHeader,
} from "./changelogMedia/format.ts";
import { headPendingUpload } from "./database/fichier_upload.ts";
import {
  copyObject,
  deleteObject,
  getObject,
  listObjectKeys,
  pendingKey,
} from "./objectStorage.ts";
import { getMaxUploadSizeBytes, UploadedFichierError } from "./upload.ts";

import type { UploadedFichier } from "@pitchou/types/API_Pitchou.ts";

// Changelog media lives under its own prefix, apart from the dossier `files/`.
const STORAGE_PREFIX = "changelog/";
// The pending upload lifecycle also removes staging copies left by a server crash.
const STAGING_PREFIX = "pending/changelog-validation/";

/** Both apps serve an entry's media at `/changelog-media/<entryId>/<fileName>`. */
export const CHANGELOG_MEDIA_URL_PREFIX = "/changelog-media/";

export function isValidMediaFileName(fileName: string): boolean {
  return mediaContentType(fileName) !== undefined;
}

export function changelogMediaEntryId(param: string): number | null {
  const id = Number(param);
  return /^[1-9]\d{0,9}$/u.test(param) && id <= 2_147_483_647 ? id : null;
}

function mediaKey(entryId: number, fileName: string): string {
  return `${STORAGE_PREFIX}${entryId}/${fileName}`;
}

export function changelogMediaUrl(entryId: number, fileName: string): string {
  return `${CHANGELOG_MEDIA_URL_PREFIX}${entryId}/${fileName}`;
}

function ownMediaFileName(src: string, entryId: number): string | null {
  const prefix = `${CHANGELOG_MEDIA_URL_PREFIX}${entryId}/`;
  if (!src.startsWith(prefix)) return null;
  const fileName = src.slice(prefix.length);
  return isValidMediaFileName(fileName) ? fileName : null;
}

/** `true` when `src` points at a media object belonging to entry `entryId`. */
export function isOwnMediaUrl(src: string, entryId: number): boolean {
  return ownMediaFileName(src, entryId) !== null;
}

/**
 * File names of the entry's own media referenced in `contenu`. A plain regex is
 * enough because `contenu` is sanitize-html output: src attributes are always
 * double-quoted, and our URLs contain no character that gets entity-escaped.
 */
export function referencedMediaFileNames(entryId: number, contenu: string): Set<string> {
  const fileNames = new Set<string>();
  for (const match of contenu.matchAll(/src="([^"]*)"/gu)) {
    const fileName = ownMediaFileName(match[1], entryId);
    if (fileName !== null) fileNames.add(fileName);
  }
  return fileNames;
}

/** Public media must be embedded in the entry's saved HTML. */
export function hasChangelogMediaReference(contenu: string, entryId: number, fileName: string) {
  const url = changelogMediaUrl(entryId, fileName);
  let referenced = false;
  sanitizeHtml(contenu, {
    allowedTags: ["img", "video"],
    allowedAttributes: { img: ["src"], video: ["src"] },
    exclusiveFilter: ({ attribs }) => {
      referenced ||= attribs.src === url;
      return true;
    },
  });
  return referenced;
}

async function validateStagedMedia(stagedKey: string, name: string): Promise<string> {
  const { body, contentType, contentLength } = await getObject(stagedKey);
  try {
    if (contentLength === undefined)
      throw new Error("Staged changelog media has no content length");
    if (contentLength > getMaxUploadSizeBytes()) {
      throw new UploadedFichierError(413, `Le fichier ${name} est trop volumineux.`);
    }
    const extension = mediaExtension(contentType);
    if (!matchesMediaFormat(await readMediaHeader(body), extension)) {
      throw new UploadedFichierError(
        400,
        `Le contenu du fichier ${name} ne correspond pas à son type.`,
      );
    }
    return extension;
  } finally {
    body.destroy();
  }
}

/** Registers the validated copy because the browser can still replace the pending object. */
export async function registerChangelogMediaUpload(
  entryId: number,
  upload: UploadedFichier,
): Promise<string> {
  const { contentType } = await headPendingUpload(upload);
  mediaExtension(contentType);
  const sourceKey = pendingKey(upload.id);
  const stagedKey = `${STAGING_PREFIX}${randomUUID()}`;
  try {
    await copyObject(sourceKey, stagedKey);
    const extension = await validateStagedMedia(stagedKey, upload.name);
    const fileName = `${randomUUID()}.${extension}`;
    await copyObject(stagedKey, mediaKey(entryId, fileName));
    await deleteObject(sourceKey).catch(() => {});
    return changelogMediaUrl(entryId, fileName);
  } finally {
    await deleteObject(stagedKey).catch(() => {});
  }
}

export async function getChangelogMedia(
  entryId: number,
  fileName: string,
): Promise<{ body: Readable; contentType: string; contentLength?: number } | null> {
  const contentType = mediaContentType(fileName);
  if (!contentType) return null;
  try {
    return { ...(await getObject(mediaKey(entryId, fileName))), contentType };
  } catch (err) {
    if ((err as { name?: string }).name === "NoSuchKey") return null;
    throw err;
  }
}

/**
 * Streaming response for a `/changelog-media/<entry>/<file>` route, shared by
 * both apps; `null` (→ 404) for anything invalid or missing.
 */
export async function changelogMediaResponse(
  entryId: number,
  fileName: string,
): Promise<Response | null> {
  const media = await getChangelogMedia(entryId, fileName);
  if (!media) return null;

  const headers = new Headers({
    "content-type": media.contentType,
    "x-content-type-options": "nosniff",
  });
  if (media.contentLength !== undefined) {
    headers.set("content-length", String(media.contentLength));
  }
  return new Response(Readable.toWeb(media.body) as ReadableStream, { headers });
}

/** Deletes the entry's stored media that `contenu` no longer references. */
export async function cleanupChangelogMediaOrphans(
  entryId: number,
  contenu: string,
): Promise<void> {
  const referenced = referencedMediaFileNames(entryId, contenu);
  for (const key of await listObjectKeys(`${STORAGE_PREFIX}${entryId}/`)) {
    const fileName = key.split("/").pop()!;
    if (!referenced.has(fileName)) await deleteObject(key);
  }
}

export async function deleteAllChangelogMedia(entryId: number): Promise<void> {
  for (const key of await listObjectKeys(`${STORAGE_PREFIX}${entryId}/`)) {
    await deleteObject(key);
  }
}
