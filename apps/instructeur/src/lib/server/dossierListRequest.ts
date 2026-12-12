import { error } from "@sveltejs/kit";
import type { DossiersListScope } from "@pitchou/types/dossierList.ts";
import { InvalidListParamsError } from "@pitchou/server/database/dossier/list/params.ts";

export function dossierListScope(params: URLSearchParams): DossiersListScope {
  const scope = params.get("scope") ?? "all";
  if (scope !== "all" && scope !== "followed") error(400, "Périmètre de liste invalide.");
  return scope;
}

/** A list URL that cannot be read is the client's error (400), never a server failure. */
export async function readListQuery<T>(read: Promise<T>): Promise<T> {
  try {
    return await read;
  } catch (cause) {
    if (cause instanceof InvalidListParamsError) error(400, cause.message);
    throw cause;
  }
}
