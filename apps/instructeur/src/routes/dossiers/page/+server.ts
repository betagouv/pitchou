import type { RequestHandler } from "./$types";
import { requireUserId } from "#lib/server/auth.ts";
import { dossierListScope, readListQuery } from "#lib/server/dossierListRequest.ts";
import { getDossiersListPage } from "@pitchou/server/database/dossier/list.ts";
import { jsonListResponse } from "@pitchou/server/jsonListResponse.ts";

export const GET: RequestHandler = async ({ locals, url, request }) => {
  const userId = requireUserId(locals);
  const scope = dossierListScope(url.searchParams);
  const page = await readListQuery(getDossiersListPage(userId, url.searchParams, scope));
  return jsonListResponse(page, request.headers.get("accept-encoding"));
};
