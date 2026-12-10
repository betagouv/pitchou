import type { DossierSummary } from "@pitchou/types/API_Pitchou.ts";
import type { DossiersListOptions } from "@pitchou/types/dossierList.ts";
import type { PitchouState } from "#lib/state/store.svelte.ts";
import {
  departements as allDepartements,
  departementNameByCode,
} from "@pitchou/common/departements.ts";
import { especeLabel } from "@pitchou/common/especesUtils.ts";
import {
  activiteSelectEntries,
  type ActiviteForSelect,
  type ActiviteGroupeForSelect,
} from "@pitchou/ui/activites/activiteSelectEntries.ts";
import type { SelectEntry } from "@pitchou/ui/Select/options.ts";

export type DepartementOption = { code: string; name: string };

/** The parts of the activity referentiel (served by /api/activites) the filters need. */
export type ActiviteReferentielLite = {
  groupes: ActiviteGroupeForSelect[];
  activites: ActiviteForSelect[];
};

/**
 * Entries of the activity filter: the available activities, grouped under colored group
 * headers with their icon. Falls back to a flat list while the referentiel has not loaded;
 * activities the referentiel does not know are kept as loose options.
 */
export function activiteFilterEntries(
  referentiel: ActiviteReferentielLite | null,
  available: DossiersListOptions["activites"],
): SelectEntry<string>[] {
  if (!referentiel) return available.map(({ code, label }) => ({ value: code, label }));

  const availableCodes = new Set<string>(available.map(({ code }) => code));
  const grouped = activiteSelectEntries(
    referentiel.activites.filter(({ code }) => availableCodes.has(code)),
    referentiel.groupes,
  );
  const knownCodes = new Set(referentiel.activites.map(({ code }) => code));
  const loose = available
    .filter(({ code }) => !knownCodes.has(code))
    .map(({ code, label }) => ({ value: code as string, label }));
  return [...grouped, ...loose];
}

export function listAvailableDepartements(dossiers: DossierSummary[]): DepartementOption[] {
  const presentCodes = new Set<string>();
  for (const dossier of dossiers) {
    for (const code of dossier.departments ?? []) presentCodes.add(code);
  }
  const unknownCodes = [...presentCodes]
    .filter((code) => !departementNameByCode.has(code))
    .map((code) => ({ code, name: code }));
  return [...allDepartements, ...unknownCodes].sort((a, b) =>
    a.code.localeCompare(b.code, "fr", { numeric: true }),
  );
}

export function listAssignedDepartements(codes: ReadonlySet<string>): DepartementOption[] {
  return [...codes]
    .map((code) => ({ code, name: departementNameByCode.get(code) ?? code }))
    .sort((a, b) => a.code.localeCompare(b.code, "fr", { numeric: true }));
}

export function especeLabelByCD_REF(
  especeByCD_REF: PitchouState["espèceByCD_REF"],
): Map<string, string> {
  if (!especeByCD_REF) return new Map();
  return new Map([...especeByCD_REF].map(([cdRef, espece]) => [cdRef, especeLabel(espece)]));
}
