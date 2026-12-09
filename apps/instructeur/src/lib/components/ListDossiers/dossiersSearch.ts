import type { DossierSummary } from "@pitchou/types/API_Pitchou.ts";
import { removeAccents } from "@pitchou/common/stringManipulation.ts";
import { departementNameByCode } from "@pitchou/common/departements.ts";
import { acteursSearchTerms, porteurDeProjetSearchTerms } from "#lib/dossier/displayDossier.ts";
import type { DossiersContext } from "./query.ts";

/** Strips accents and lowercases so the search is accent- and case-insensitive. */
function normalize(text: string): string {
  return removeAccents(text).toLowerCase();
}

/**
 * Splits a search query into individual terms. Punctuation and whitespace separate
 * terms, so « 24, carriere » yields two terms that are matched independently (AND).
 */
export function searchTerms(text: string): string[] {
  return normalize(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Prepends a search to the recent list: trims, moves an existing duplicate to the top
 * (case-insensitive), caps at `max`.
 */
export function addRecentSearch(searches: string[], text: string, max = 3): string[] {
  const trimmed = text.trim();
  if (!trimmed) return searches;
  return [trimmed, ...searches.filter((s) => s.toLowerCase() !== trimmed.toLowerCase())].slice(
    0,
    max,
  );
}

/** Emails of the instructeurs following the given dossier. */
function instructeurEmailsForDossier(
  dossierId: DossierSummary["id"],
  followRelations: DossiersContext["followRelations"],
): string[] {
  if (!followRelations) return [];
  const emails: string[] = [];
  for (const [email, dossiers] of followRelations) {
    if (dossiers.has(dossierId)) emails.push(email);
  }
  return emails;
}

let especesTextByDossier = new WeakMap<DossierSummary, string>();
let cachedEspeceByCD_REF: DossiersContext["especeByCD_REF"];

export function especesSearchableText(
  dossier: DossierSummary,
  especeByCD_REF: DossiersContext["especeByCD_REF"],
): string {
  if (!especeByCD_REF) return "";
  if (especeByCD_REF !== cachedEspeceByCD_REF) {
    cachedEspeceByCD_REF = especeByCD_REF;
    especesTextByDossier = new WeakMap();
  }
  const cached = especesTextByDossier.get(dossier);
  if (cached !== undefined) return cached;

  const names: string[] = [];
  for (const cdRef of dossier.especesImpacteesCD_REF ?? []) {
    const espece = especeByCD_REF.get(cdRef);
    if (!espece) continue;
    names.push(...espece.nomsVernaculaires, ...espece.nomsScientifiques);
  }
  const text = normalize(names.join(" "));
  especesTextByDossier.set(dossier, text);
  return text;
}

/**
 * Every searchable field of a dossier concatenated and normalised. Covers the nom,
 * commentaire libre, activité principale, départements (code + name), communes (name +
 * postal code), régions, décision numéros, porteur de projet, déposants and mandataires, the DS number, the
 * ONAGRE identifier, the Onagre creator of the demande, the instructeurs following the dossier and the impacted especes.
 */
const baseTextByDossier = new WeakMap<DossierSummary, string>();

/** Store summaries are frozen and replaced on edits, so their text can be reused. */
export function baseSearchableText(dossier: DossierSummary): string {
  const cached = baseTextByDossier.get(dossier);
  if (cached !== undefined) return cached;
  const parts: (string | null | undefined)[] = [
    dossier.name,
    dossier.projet?.name,
    dossier.projet?.demandeLabel,
    dossier.latestCommentaire,
    dossier.main_activite,
    dossier.activite_label,
    dossier.demarche_numerique_number,
    dossier.onagre_demande_identifier,
    dossier.onagreDemandeCreator,
    ...porteurDeProjetSearchTerms(dossier.porteur_de_projet),
    ...acteursSearchTerms(dossier.acteurs),
  ];

  for (const code of dossier.departments ?? []) {
    parts.push(code, departementNameByCode.get(code));
  }
  for (const commune of dossier.communes ?? []) {
    parts.push(commune.name, commune.postalCode);
  }
  for (const region of dossier.regions ?? []) {
    parts.push(region);
  }
  for (const decision of dossier.decisionsAdministratives ?? []) {
    parts.push(decision.number);
  }
  const text = normalize(parts.filter(Boolean).join(" "));
  if (Object.isFrozen(dossier)) baseTextByDossier.set(dossier, text);
  return text;
}

export function searchableText(dossier: DossierSummary, ctx: DossiersContext): string {
  const instructeurs = normalize(
    instructeurEmailsForDossier(dossier.id, ctx.followRelations).join(" "),
  );
  const especes = especesSearchableText(dossier, ctx.especeByCD_REF);
  return `${baseSearchableText(dossier)} ${instructeurs} ${especes}`;
}

/**
 * True when the dossier matches the search: every term must appear (as a substring, so
 * a partial input already matches) somewhere in its searchable fields. Terms combine
 * with AND, letting « 24 carriere » cross the département and the activité.
 */
export function dossierMatchesSearch(
  dossier: DossierSummary,
  terms: string[],
  ctx: DossiersContext,
  instructeursByDossier?: ReadonlyMap<DossierSummary["id"], string>,
): boolean {
  if (terms.length === 0) return true;
  const base = baseSearchableText(dossier);
  let related: string | undefined;
  return terms.every((term) => {
    if (base.includes(term)) return true;
    const instructeurs = instructeursByDossier
      ? (instructeursByDossier.get(dossier.id) ?? "")
      : normalize(instructeurEmailsForDossier(dossier.id, ctx.followRelations).join(" "));
    related ??= `${instructeurs} ${especesSearchableText(dossier, ctx.especeByCD_REF)}`;
    return related.includes(term);
  });
}

/** Invert the follow relation once per search instead of scanning every person per demande. */
export function createSearchMatcher(terms: string[], ctx: DossiersContext) {
  const instructeursByDossier = new Map<DossierSummary["id"], string>();
  for (const [email, ids] of ctx.followRelations ?? []) {
    const normalizedEmail = normalize(email);
    for (const id of ids) {
      const previous = instructeursByDossier.get(id);
      instructeursByDossier.set(id, previous ? `${previous} ${normalizedEmail}` : normalizedEmail);
    }
  }
  return (dossier: DossierSummary) =>
    dossierMatchesSearch(dossier, terms, ctx, instructeursByDossier);
}
