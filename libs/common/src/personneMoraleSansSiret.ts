import type { PorteurDeProjetPersonneMoraleSansSiret } from "@pitchou/types/porteurDeProjet.ts";

/** A name, an optional address and an optional nine-digit SIREN. */
export function isPersonneMoraleSansSiret(
  value: unknown,
): value is PorteurDeProjetPersonneMoraleSansSiret {
  if (value === null || typeof value !== "object") return false;
  const porteur = value as Record<string, unknown>;
  return (
    porteur.type === "personne_morale_sans_siret" &&
    typeof porteur.name === "string" &&
    porteur.name.trim().length > 0 &&
    (porteur.address === null || typeof porteur.address === "string") &&
    (porteur.siren === null ||
      (typeof porteur.siren === "string" && /^\d{9}$/u.test(porteur.siren)))
  );
}
