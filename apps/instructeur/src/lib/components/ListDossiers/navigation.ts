import { buildDossiersSearchParams, type DossiersQuery } from "./listModel.ts";

/** Each list change adds a history entry, so the browser's back button restores the previous one. */
export function navigateDossiers(
  goto: (url: string, options: any) => unknown,
  pathname: string,
  next: DossiersQuery,
) {
  const search = buildDossiersSearchParams(next).toString();
  return goto(search ? `?${search}` : pathname, { replace: false, reset: false });
}
