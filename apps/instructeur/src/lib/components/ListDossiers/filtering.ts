import {
  WITHOUT_INSTRUCTEUR,
  copyDossiersQuery,
  defaultDossiersQuery,
  type DossiersQuery,
} from "./query.ts";

/**
 * Resets every Filtrer-panel filter to its default, keeping the text search and the sort.
 * The page is reset to 1 since the result set changes.
 */
export function clearFilters(query: DossiersQuery): DossiersQuery {
  return {
    ...defaultDossiersQuery(),
    text: query.text,
    sort: query.sort,
    order: query.order,
    pageSize: query.pageSize,
  };
}

export function toggleQuickFilter(
  query: DossiersQuery,
  key: "withoutInstructeur" | "enjeu" | "actionInstructeur" | "nouveaute",
): DossiersQuery {
  const next = { ...copyDossiersQuery(query), page: 1 };
  if (key === "withoutInstructeur") {
    next.instructeur = query.instructeur.includes(WITHOUT_INSTRUCTEUR)
      ? query.instructeur.filter((value) => value !== WITHOUT_INSTRUCTEUR)
      : [...query.instructeur, WITHOUT_INSTRUCTEUR];
  } else if (key === "nouveaute") {
    next.nouveaute = query.nouveaute === "oui" ? "" : "oui";
  } else {
    next[key] = !query[key];
  }
  return next;
}
