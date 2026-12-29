import { randomUUID } from "node:crypto";
import { addAbortSignal, Readable } from "node:stream";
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
  listObjectMetadata,
  pendingKey,
} from "./objectStorage.ts";
import { getMaxUploadSizeBytes, onMissingUpload, UploadedFichierError } from "./upload.ts";
import type { UploadedFichier } from "@pitchou/types/API_Pitchou.ts";

// Changelog media lives under its own prefix, apart from the dossier `files/`.
const STORAGE_PREFIX = "changelog/";
const MEDIA_GRACE_MS = 60 * 60 * 1_000;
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

/** Cleanup and public access must agree on which images and videos are embedded. */
export function referencedMediaFileNames(entryId: number, contenu: string): Set<string> {
  const fileNames = new Set<string>();
  sanitizeHtml(contenu, {
    allowedTags: ["img", "video"],
    allowedAttributes: { img: ["src"], video: ["src"] },
    exclusiveFilter: ({ attribs }) => {
      const fileName = ownMediaFileName(attribs.src ?? "", entryId);
      if (fileName !== null) fileNames.add(fileName);
      return true;
    },
  });
  return fileNames;
}

export function hasChangelogMediaReference(contenu: string, entryId: number, fileName: string) {
  return referencedMediaFileNames(entryId, contenu).has(fileName);
}

async function validateStagedMedia(
  stagedKey: string,
  name: string,
  signal: AbortSignal,
): Promise<string> {
  const { body, contentType, contentLength } = await getObject(stagedKey, signal);
  try {
    if (contentLength === undefined)
      throw new Error("Staged changelog media has no content length");
    if (contentLength > getMaxUploadSizeBytes()) {
      throw new UploadedFichierError(413, `Le fichier ${name} est trop volumineux.`);
    }
    const extension = mediaExtension(contentType);
    if (!matchesMediaFormat(await readMediaHeader(addAbortSignal(signal, body)), extension)) {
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
  // The browser upload has finished. Registration holds the shared admin write lock.
  const signal = AbortSignal.timeout(3 * 60 * 1000);
  const { contentType } = await headPendingUpload(upload, signal);
  mediaExtension(contentType);
  const sourceKey = pendingKey(upload.id);
  const stagedKey = `${STAGING_PREFIX}${randomUUID()}`;
  let registered = false;
  try {
    await copyObject(sourceKey, stagedKey, signal).catch(onMissingUpload(upload.name));
    const extension = await validateStagedMedia(stagedKey, upload.name, signal);
    const fileName = `${randomUUID()}.${extension}`;
    await copyObject(stagedKey, mediaKey(entryId, fileName), signal);
    registered = true;
    return changelogMediaUrl(entryId, fileName);
  } finally {
    // Cleanup can still run after registration times out. Keep the source on failure.
    const cleanup = AbortSignal.timeout(10_000);
    const deletions = [deleteObject(stagedKey, cleanup)];
    if (registered) deletions.push(deleteObject(sourceKey, cleanup));
    await Promise.allSettled(deletions);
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

/** Keep recent uploads and files whose age storage cannot confirm. */
export async function cleanupChangelogMediaOrphans(
  entryId: number,
  contenu: string,
  updatedAt: Date,
): Promise<void> {
  const cutoff = Date.now() - MEDIA_GRACE_MS;
  // Another tab can trigger cleanup just after autosave removes an old image.
  // Use the last save as a conservative bound on removal time so Undo still works.
  if (!Number.isFinite(updatedAt.getTime()) || updatedAt.getTime() > cutoff) return;

  const prefix = `${STORAGE_PREFIX}${entryId}/`;
  const referenced = referencedMediaFileNames(entryId, contenu);
  // The editor holds the shared admin write lock. Give the entire cleanup one deadline.
  const signal = AbortSignal.timeout(10_000);
  try {
    for (const { key, lastModified } of await listObjectMetadata(prefix, signal)) {
      if (signal.aborted) return;
      const fileName = key.slice(prefix.length);
      if (!isValidMediaFileName(fileName) || referenced.has(fileName)) continue;
      if (lastModified && lastModified.getTime() <= cutoff) await deleteObject(key, signal);
    }
  } catch (error) {
    // A later editor visit can recheck remaining files against the latest saved content.
    const requestAborted = error instanceof Error && error.name === "AbortError";
    if (signal.aborted && (error === signal.reason || requestAborted)) return;
    throw error;
  }
}

export async function deleteAllChangelogMedia(entryId: number): Promise<void> {
  const signal = AbortSignal.timeout(10_000);
  for (const { key } of await listObjectMetadata(`${STORAGE_PREFIX}${entryId}/`, signal)) {
    signal.throwIfAborted();
    await deleteObject(key, signal);
  }
}
