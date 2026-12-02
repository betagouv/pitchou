import type { DossierSummary } from "@pitchou/types/API_Pitchou.ts";
import { porteurDeProjetName } from "#lib/dossier/displayDossier.ts";

export type Applicant = { role: "Porteur de projet" | "Bénéficiaire"; name: string };

/**
 * Cards show the porteur de projet's name only; other dossier views still include the SIRET.
 * Without a named porteur, they fall back on the bénéficiaire, which Onagre dossiers provide.
 */
export function applicant(dossier: DossierSummary): Applicant {
  const porteur = porteurDeProjetName(dossier.porteur_de_projet);
  if (porteur) return { role: "Porteur de projet", name: porteur };

  const beneficiaire = dossier.acteurs
    ?.filter(({ involvements }) => involvements.includes("beneficiaire"))
    .map(({ last_name, first_names }) => [last_name, first_names].filter(Boolean).join(" "))
    .find(Boolean);
  if (beneficiaire) return { role: "Bénéficiaire", name: beneficiaire };

  return { role: "Porteur de projet", name: "Non renseigné" };
}
