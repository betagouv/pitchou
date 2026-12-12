const REFERENCE = /^\d{4}-\d{5}-[\dA-Z]{3}-(\d{3})$/u;

/** Rank of a demande in its Onagre project: the end of its reference, 2021-01158-041-005 → 005. */
export function onagreDemandeRank(reference: string | null | undefined): string | undefined {
  return reference?.match(REFERENCE)?.[1];
}

/** An imported demande is named after its project, followed by its rank when it has one. */
export function onagreDemandeName(projectName: string, reference: string | null | undefined) {
  const rank = onagreDemandeRank(reference);
  return rank ? `${projectName} ${rank}` : projectName;
}
