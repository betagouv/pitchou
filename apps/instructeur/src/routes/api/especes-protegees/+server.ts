import { jsonListResponse } from "@pitchou/server/jsonListResponse.ts";
import type { RequestHandler } from "./$types";
import {
  getEspecesProtegees,
  getEspecesProtegeesWithoutDocuments,
} from "@pitchou/server/especeProtegee.ts";

export const GET: RequestHandler = async ({ request, url }) => {
  const rows =
    url.searchParams.get("documents") === "0"
      ? await getEspecesProtegeesWithoutDocuments()
      : await getEspecesProtegees();
  return jsonListResponse(rows, request.headers.get("accept-encoding"));
};
