export const dossierSources = [
  "unknown",
  "pitchou",
  "demarche_numerique",
  // Import platforms: dossiers brought into Pitchou from another tool.
  "gunenv",
  "onagre",
  "import_fichier",
] as const;

export type DossierSource = (typeof dossierSources)[number];

/** Sources offered by the dossier list filter, in display order */
export const filterableDossierSources = ["demarche_numerique", "onagre"] as const;

export type FilterableDossierSource = (typeof filterableDossierSources)[number];

export const FILTERABLE_DOSSIER_SOURCE_LABEL: Record<FilterableDossierSource, string> = {
  demarche_numerique: "Démarches Numériques",
  onagre: "Onagre",
};

/** Keeps the known filterable sources, deduplicated; unknown values are dropped */
export function readDossierSourceFilter(values: readonly string[]): FilterableDossierSource[] {
  return filterableDossierSources.filter((source) => values.includes(source));
}

export function isDossierSource(value: unknown): value is DossierSource {
  return dossierSources.includes(value as DossierSource);
}
