import type { RequestHandler } from "./$types";
import { requireUserId } from "#lib/server/auth.ts";
import { getDossiersSummariesForUser } from "@pitchou/server/database/dossier.ts";
import { jsonListResponse } from "@pitchou/server/jsonListResponse.ts";

export const GET: RequestHandler = async ({ locals, request }) => {
  const userId = requireUserId(locals);
  return jsonListResponse(
    await getDossiersSummariesForUser(userId),
    request.headers.get("accept-encoding"),
  );
};
