import { error } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import {
  changelogMediaEntryId,
  changelogMediaResponse,
  hasChangelogMediaReference,
  isValidMediaFileName,
} from "@pitchou/server/changelogMedia.ts";
import { getPublishedChangelogContenu } from "@pitchou/server/database/changelog.ts";

export const GET: RequestHandler = async ({ params, setHeaders }) => {
  setHeaders({ "cache-control": "public, no-cache" });
  const entryId = changelogMediaEntryId(params.entry);
  if (entryId === null || !isValidMediaFileName(params.file)) error(404, "Média introuvable");

  const contenu = await getPublishedChangelogContenu(entryId);
  if (contenu === undefined || !hasChangelogMediaReference(contenu, entryId, params.file)) {
    error(404, "Média introuvable");
  }
  const response = await changelogMediaResponse(entryId, params.file);
  if (!response) {
    error(404, "Média introuvable");
  }
  return response;
};
