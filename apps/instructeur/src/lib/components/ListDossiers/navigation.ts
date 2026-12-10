import { buildDossiersSearchParams, readDossiersQuery, type DossiersQuery } from "./listModel.ts";

export type ListGoto = (url: string, options: { replace: boolean; reset: boolean }) => unknown;

/**
 * Validated changes add a history entry, so the browser's back button restores the previous
 * list; live changes replace the current entry. Resolves to false, without navigating, when the
 * URL already shows the target.
 */
export async function navigateDossiers(
  goto: ListGoto,
  current: URL,
  next: DossiersQuery,
  replace = false,
): Promise<boolean> {
  const search = buildDossiersSearchParams(next).toString();
  const shown = buildDossiersSearchParams(readDossiersQuery(current.searchParams)).toString();
  if (search === shown) return false;
  await goto(search ? `?${search}` : current.pathname, { replace, reset: false });
  return true;
}
