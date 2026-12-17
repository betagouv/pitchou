import { error, json } from "@sveltejs/kit";
import { listGroupDossiers } from "@pitchou/server/administration.ts";
import { isGroupId } from "#lib/server/administration.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params, url }) => {
  if (!isGroupId(params.groupId)) error(400, "Identifiant de groupe invalide");
  return json(await listGroupDossiers(params.groupId, Number(url.searchParams.get("page"))));
};
