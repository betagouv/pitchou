import { filterByInstructeur } from "./filtering/instructeur.ts";
import { filterByDate } from "./filtering/date.ts";
export { dossierIsFollowed } from "./filtering/instructeur.ts";
export { dossierDate } from "./filtering/date.ts";
import type { DossierSummary } from "@pitchou/types/API_Pitchou.ts";
import { removeAccents } from "@pitchou/common/stringManipulation.ts";
import { isOfficialAvisExpert } from "@pitchou/common/avisExpert.ts";
import { createSearchMatcher, searchTerms } from "./dossiersSearch.ts";
import { filterByLocalisation } from "./localisation.ts";
import {
  WITHOUT_INSTRUCTEUR,
  copyDossiersQuery,
  defaultDossiersQuery,
  type DossiersContext,
  type DossiersQuery,
} from "./query.ts";

/** Applies the text search and every active filter of `query` */
export function filterDossiers(
  dossiers: DossierSummary[],
  query: DossiersQuery,
  ctx: DossiersContext,
): DossierSummary[] {
  const { notificationByDossier, followRelations } = ctx;
  let result = filterByLocalisation(dossiers, query, ctx.followedOnly);
  const sources = new Set<string>(query.source);
  if (sources.size > 0) result = result.filter((dossier) => sources.has(dossier.source));

  if (query.text.trim()) {
    const terms = searchTerms(query.text);
    result = result.filter(createSearchMatcher(terms, ctx));
  }
  if (query.phase.length > 0) {
    result = result.filter((dossier) => query.phase.includes(dossier.phase));
  }
  if (query.activite.length > 0) {
    result = result.filter(
      (dossier) => dossier.activite_code !== null && query.activite.includes(dossier.activite_code),
    );
  }
  if (query.espece.length > 0) {
    const selected = new Set(query.espece);
    result = result.filter((dossier) =>
      (dossier.especesImpacteesCD_REF ?? []).some((cdRef) => selected.has(cdRef)),
    );
  }
  if (query.actionInstructeur) {
    result = result.filter((dossier) => dossier.next_action_expected_from === "Instructeur");
  }
  if (query.prochaineAction.length > 0) {
    const selected = query.prochaineAction as readonly string[];
    result = result.filter(
      (dossier) =>
        dossier.next_action_expected_from !== null &&
        selected.includes(dossier.next_action_expected_from),
    );
  }
  result = filterByInstructeur(result, query, followRelations);
  if (query.nouveaute === "oui") {
    result = result.filter((dossier) => notificationByDossier.get(dossier.id)?.viewed === false);
  } else if (query.nouveaute === "non") {
    result = result.filter((dossier) => notificationByDossier.get(dossier.id)?.viewed !== false);
  }
  if (query.enjeu) {
    result = result.filter((dossier) => dossier.enjeu === true);
  }
  if (query.decisionText.trim()) {
    const needle = removeAccents(query.decisionText.trim()).toLowerCase();
    result = result.filter((dossier) =>
      (dossier.decisionsAdministratives ?? []).some(
        (decision) =>
          decision.number != null && removeAccents(decision.number).toLowerCase().includes(needle),
      ),
    );
  }
  if (query.decisionAbsente) {
    // « non renseignée » = no décision administrative has an attached file.
    result = result.filter(
      (dossier) => !(dossier.decisionsAdministratives ?? []).some((decision) => decision.hasFile),
    );
  }
  if (query.avisExpertManquant) {
    // « non renseigné » = no CNPN/CSRPN/Ministre avis has an attached avis file.
    result = result.filter(
      (dossier) =>
        !(dossier.avisExperts ?? []).some(
          (avis) => isOfficialAvisExpert(avis.expert) && avis.hasAvisFile,
        ),
    );
  }
  if (query.especesImpacteesAbsente) {
    result = result.filter((dossier) => !dossier.especesImpacteesRenseignees);
  }
  result = filterByDate(result, query, notificationByDossier);

  return result;
}

/** URL param keys driven by the Filtrer panel (text search, sort and page excluded) */
const FILTER_PARAM_KEYS = [
  "source",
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
  "dateField",
  "from",
  "to",
] as const;

/** Updates that clear every Filtrer-panel filter; text search, sort and page are left untouched */
export function buildClearFiltersUpdates(): Record<string, null> {
  return Object.fromEntries(FILTER_PARAM_KEYS.map((key) => [key, null]));
}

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
