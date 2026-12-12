import type { DossierInitializer } from "@pitchou/types/database/public/Dossier.ts";

/** Each dated échéance falls on a different day, later for higher indexes. */
const dueDate = (index: number) => new Date(Date.UTC(2026, 0, 1 + index));

/** Raw activity labels: 6 and 8 map to « carrieres », 10 has none, the others to « autre ». */
function mainActivite(index: number) {
  if (index === 6 || index === 8) return "Carrières";
  if (index === 10) return null;
  return index % 2 ? "Activité introuvable" : "Demande scientifique";
}

/** 12 awaits nobody and 14 awaits the CNPN/CSRPN; the others alternate. */
function nextAction(index: number) {
  if (index === 12) return null;
  if (index === 14) return "CNPN/CSRPN" as const;
  return index % 2 ? ("Instructeur" as const) : ("Pétitionnaire" as const);
}

/**
 * 16 spans two départements, 18 has none and 24 holds a JSON null; the read-only 32 keeps
 * Corsica's former code. The others alternate between Dordogne (odd) and Gironde (even).
 */
function departments(index: number) {
  if (index === 16) return JSON.stringify(["33", "47"]);
  if (index === 32) return JSON.stringify(["20"]);
  if (index === 18) return null;
  if (index === 24) return JSON.stringify(null);
  return JSON.stringify([index % 2 ? "24" : "33"]);
}

/** The listed dossier at this index, before its relations are seeded. */
export function dossierRow(index: number): Partial<DossierInitializer> {
  return {
    name: `Projet ${index}`,
    depot_date:
      index === 34 ? null : new Date(`2025-01-${String((index % 28) + 1).padStart(2, "0")}`),
    departments: departments(index),
    // A non-array JSON value holds no commune or région, as if it were empty.
    ...(index === 24 ? { communes: JSON.stringify({ name: "Bordeaux" }), regions: "{}" } : {}),
    main_activite: mainActivite(index),
    next_due_date: index % 3 ? dueDate(index) : null,
    next_action_expected_from: nextAction(index),
    enjeu: index % 3 === 0,
    // Onagre dossiers sort and filter on their DDEP deposit date, which may be unknown.
    ...(index >= 20 && index <= 22
      ? {
          source: "onagre" as const,
          ddep_depot_date: [
            new Date("2025-02-10T12:00:00Z"),
            new Date("2024-12-01T12:00:00Z"),
            null,
          ][index - 20],
        }
      : {}),
  };
}
