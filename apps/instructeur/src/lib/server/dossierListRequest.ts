import { error } from "@sveltejs/kit";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { DossiersListScope } from "@pitchou/types/dossierList.ts";
import { InvalidListParamsError } from "@pitchou/server/database/dossier/list/params.ts";

export function optionalDossierId(params: URLSearchParams): DossierId | undefined {
  const values = params.getAll("dossierId");
  if (values.length === 0) return undefined;
  const id = Number(values[0]);
  if (values.length !== 1 || !Number.isInteger(id) || id < 1 || id > 2147483647)
    error(400, "Identifiant de dossier invalide.");
  return id as DossierId;
}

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
