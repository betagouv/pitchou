/**
 * @typedef {{
 *   projectId: string;
 *   projectCode?: string | null;
 *   name?: string | null;
 *   departments: string[];
 *   demandes: { id: string; code?: string | null }[];
 * }} ReconciliationSource
 * @typedef {{
 *   id: number;
 *   name?: string | null;
 *   onagre_demande_identifier?: string | null;
 *   departments?: unknown;
 *   primary_department?: string | null;
 * }} ReconciliationTarget
 * @typedef {{
 *   dossierId: number;
 *   reasons: ("demande_reference" | "project_reference" | "same_name_and_department" | "similar_name_and_department")[];
 *   demandeIds: string[];
 *   reference: string | null;
 *   name: string | null;
 * }} ReconciliationCandidate
 */

/** @param {string | null | undefined} value */
function normalizeOnagreReference(value) {
  return (value ?? "")
    .normalize("NFKC")
    .replaceAll(/[‐‑‒–—−]/gu, "-")
    .replaceAll(/\s*-\s*/gu, "-")
    .trim()
    .toLowerCase();
}

/**
 * Extract complete codes without accepting numeric prefixes of longer references.
 * @param {string | null | undefined} value
 */
function onagreReferences(value) {
  const normalized = normalizeOnagreReference(value);
  return new Set([
    ...(normalized ? [normalized] : []),
    ...(normalized.match(/(?<![\p{L}\p{N}-])\d{4}(?:-[a-z0-9]+){2,5}(?![\p{L}\p{N}-])/gu) ?? []),
  ]);
}

/** @param {string | null | undefined} value */
const normalizeName = (value) =>
  (value ?? "")
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, " ")
    .trim();
const stopWords = new Set(
  "de du des la le les un une et en a au aux sur pour par d l projet demande derogation travaux amenagement creation construction protection especes protegees".split(
    " ",
  ),
);
/** @param {string} name */
const words = (name) =>
  new Set(name.split(" ").filter((word) => word.length > 2 && !stopWords.has(word)));

/**
 * Candidates require review; even a code can refer to a related or older demande.
 * @param {ReconciliationSource} source
 * @param {ReconciliationTarget[]} targets
 * @returns {ReconciliationCandidate[]}
 */
export function findOnagreCandidates(source, targets) {
  return createOnagreMatcher(targets)(source);
}

/**
 * Index existing records once for a full-dump reconciliation.
 * @param {ReconciliationTarget[]} targets
 */
export function createOnagreMatcher(targets) {
  /** @type {Map<string, Set<ReconciliationTarget>>} */
  const references = new Map();
  /** @type {Map<string, Set<ReconciliationTarget>>} */
  const departments = new Map();
  /** @type {Map<number, string>} */
  const names = new Map();
  /**
   * @param {Map<string, Set<ReconciliationTarget>>} map
   * @param {string} key
   * @param {ReconciliationTarget} target
   */
  function index(map, key, target) {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(target);
  }
  for (const target of targets) {
    for (const reference of onagreReferences(target.onagre_demande_identifier))
      index(references, reference, target);
    for (const department of [
      ...(Array.isArray(target.departments) ? target.departments : []),
      target.primary_department,
    ])
      if (typeof department === "string") index(departments, department, target);
    names.set(target.id, normalizeName(target.name));
  }
  /**
   * @param {ReconciliationSource} source
   * @returns {ReconciliationCandidate[]}
   */
  return (source) => {
    const projectCode = normalizeOnagreReference(source.projectCode);
    const name = normalizeName(source.name);
    const tokens = words(name);
    /** @type {ReconciliationCandidate[]} */
    const candidates = [];
    /** @type {Set<ReconciliationTarget>} */
    const possible = new Set();
    for (const reference of [
      projectCode,
      ...source.demandes.map((d) => normalizeOnagreReference(d.code)),
    ])
      for (const target of references.get(reference) ?? []) possible.add(target);
    /** @type {Set<ReconciliationTarget>} */
    const sameDepartmentTargets = new Set();
    for (const department of source.departments)
      for (const target of departments.get(department) ?? []) {
        possible.add(target);
        sameDepartmentTargets.add(target);
      }
    for (const target of possible) {
      const demandeIds = [
        ...new Set(
          source.demandes
            .filter((d) => d.code && references.get(normalizeOnagreReference(d.code))?.has(target))
            .map((d) => d.id),
        ),
      ];
      /** @type {ReconciliationCandidate["reasons"]} */
      const reasons = [];
      if (demandeIds.length > 0) reasons.push("demande_reference");
      if (projectCode && references.get(projectCode)?.has(target))
        reasons.push("project_reference");
      const sameDepartment = sameDepartmentTargets.has(target);
      const otherName = names.get(target.id);
      if (sameDepartment && name && name === otherName) reasons.push("same_name_and_department");
      else if (sameDepartment && tokens.size >= 3) {
        const other = words(otherName);
        const common = [...tokens].filter((word) => other.has(word)).length;
        if (common >= 3 && (2 * common) / (tokens.size + other.size) >= 0.75)
          reasons.push("similar_name_and_department");
      }
      if (reasons.length > 0)
        candidates.push({
          dossierId: target.id,
          reasons,
          demandeIds,
          reference: target.onagre_demande_identifier ?? null,
          name: target.name ?? null,
        });
    }
    return candidates.sort((a, b) => a.dossierId - b.dossierId);
  };
}
