import { error } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { changelogMediaEntryId, changelogMediaResponse } from "@pitchou/server/changelogMedia.ts";

// Media embedded in changelog entries, for the admin editor. The hooks already
// require an admin session; the public equivalent lives in the instructeur app.
export const GET: RequestHandler = async ({ params, setHeaders }) => {
  setHeaders({ "cache-control": "private, no-store" });
  const entryId = changelogMediaEntryId(params.entry);
  if (entryId === null) error(404, "Média introuvable");
  const response = await changelogMediaResponse(entryId, params.file);
  if (!response) {
    error(404, "Média introuvable");
  }
  return response;
};
