export type SearchableOption = {
  value: string;
  label: string;
  /** Shown after the label, but not searched: "13" must not match "83 - Var (13)". */
  count?: number;
};

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036F]/gu, "")
    .toLocaleLowerCase("fr");
}

export function filterSearchableOptions(
  options: SearchableOption[],
  query: string,
): SearchableOption[] {
  const terms = normalizeSearch(query).trim().split(/\s+/u).filter(Boolean);
  if (terms.length === 0) return options;
  return options.filter(({ label }) => {
    const normalizedLabel = normalizeSearch(label);
    return terms.every((term) => normalizedLabel.includes(term));
  });
}
