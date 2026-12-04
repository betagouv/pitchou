import type { PorteurDeProjetSummary } from "@pitchou/types/porteurDeProjet.ts";

export function summaryPorteurDeProjet(
  porteur: PorteurDeProjetSummary | null,
): PorteurDeProjetSummary | null {
  if (!porteur) return null;
  if (porteur.type === "entreprise") {
    const { type, legal_name, siret } = porteur;
    return { type, legal_name, siret };
  }
  if (porteur.type === "personne_morale_sans_siret") {
    const { type, name } = porteur;
    return { type, name };
  }
  const { type, first_names, last_name } = porteur;
  return { type, first_names, last_name };
}

/** Name of the porteur de projet, without its SIRET; null when there is none. */
export function porteurDeProjetName(
  porteur: PorteurDeProjetSummary | null | undefined,
): string | null {
  if (porteur?.type === "personne_morale_sans_siret") return porteur.name;
  if (porteur?.type === "entreprise") return porteur.legal_name || null;
  if (porteur?.type === "personne_physique") {
    return [porteur.last_name, porteur.first_names].filter(Boolean).join(" ") || null;
  }
  return null;
}
