import { jsonListResponse } from "@pitchou/server/jsonListResponse.ts";
import type { RequestHandler } from "./$types";
import { getEspecesProtegees } from "@pitchou/server/especeProtegee.ts";

// Auth is enforced upstream by hooks.server.ts (session and permissions).
export const GET: RequestHandler = async ({ request }) => {
  return jsonListResponse(await getEspecesProtegees(), request.headers.get("accept-encoding"));
};
