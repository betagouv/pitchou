import { untrack } from "svelte";
import { buildDossiersSearchParams, readDossiersQuery, type DossiersQuery } from "./query.ts";
import { navigateDossiers, type ListGoto } from "./navigation.ts";

const unsavedQueries = new Map<string, string>();

const QUERY_PARAMS = [
  "source",
  "q",
  "phase",
  "activite",
  "espece",
  "action",
  "departement",
  "departements",
  "localisation",
  "instructeur",
  "nouveaute",
  "actionInstructeur",
  "enjeu",
  "decision",
  "decisionAbsente",
  "avisManquant",
  "especesAbsente",
  "from",
  "to",
  "dateField",
  "sort",
  "order",
  "page",
  "pageSize",
];

function storageKey(email: string, pathname: string): string | undefined {
  if (!email || !["/mes-dossiers", "/tous-les-dossiers"].includes(pathname)) return;
  return `pitchou:dossiers-query:${encodeURIComponent(email)}:${pathname}`;
}

function saveDossiersQuery(email: string, pathname: string, query: DossiersQuery): void {
  const key = storageKey(email, pathname);
  if (!key) return;
  const saved = buildDossiersSearchParams(query).toString();
  try {
    localStorage.setItem(key, saved);
    unsavedQueries.delete(key);
  } catch {
    // Keep this tab's latest choice when readable storage contains an older query.
    unsavedQueries.set(key, saved);
  }
}

/** Forgets a list's saved query, such as one the server rejected, so a bare URL stays bare. */
export function forgetDossiersQuery(email: string, pathname: string): void {
  const key = storageKey(email, pathname);
  if (!key) return;
  try {
    localStorage.removeItem(key);
    unsavedQueries.delete(key);
  } catch {
    unsavedQueries.set(key, "");
  }
}

/**
 * Restore bare list URLs, leaving explicit URL queries in charge of the current view. A history
 * traversal shows its entry as it was, even one without any query.
 */
export function rememberDossiersQuery(
  getEmail: () => string,
  route: { url: { href: string } },
  goto: ListGoto,
  isHistoryTraversal: () => boolean,
): (next: DossiersQuery, replace?: boolean) => Promise<boolean> {
  $effect(() => {
    const email = getEmail();
    const url = new URL(route.url.href);
    const key = storageKey(email, url.pathname);
    if (!key) return;
    if (QUERY_PARAMS.some((param) => url.searchParams.has(param)) || untrack(isHistoryTraversal)) {
      saveDossiersQuery(email, url.pathname, readDossiersQuery(url.searchParams));
      return;
    }
    try {
      const saved = unsavedQueries.get(key) ?? localStorage.getItem(key);
      if (!saved) return;
      const params = buildDossiersSearchParams(readDossiersQuery(new URLSearchParams(saved)));
      if (params.size === 0) return;
      const restored = new URL(url.href);
      for (const [name, value] of params) restored.searchParams.append(name, value);
      untrack(() => goto(restored.href, { replace: true, reset: false }));
    } catch {
      // Keep the URL usable when stored preferences cannot be read.
    }
  });

  return (next, replace) => {
    const url = new URL(route.url.href);
    saveDossiersQuery(getEmail(), url.pathname, next);
    return navigateDossiers(goto, url, next, replace);
  };
}
