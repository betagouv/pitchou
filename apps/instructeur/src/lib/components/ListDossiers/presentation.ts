import type { DossierSummary } from "@pitchou/types/API_Pitchou.ts";
import type { PitchouState } from "#lib/state/store.svelte.ts";
import { porteurDeProjetName } from "#lib/dossier/displayDossier.ts";
import { onagreDemandeRank } from "@pitchou/common/onagre/demandeName.ts";

type Applicant = { role: "Porteur de projet" | "Bénéficiaire"; name: string };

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

/**
 * Each card is one dossier. Imported Onagre demandes are named « project name 005 »: the card
 * keeps that rank apart, so a long name can be shortened without hiding it.
 */
export function dossierTitle(dossier: DossierSummary): { name: string; number?: string } {
  const name = dossier.name || "(nom non renseigné)";
  const rank =
    dossier.source === "onagre" ? onagreDemandeRank(dossier.onagre_demande_identifier) : undefined;
  return rank && name.endsWith(` ${rank}`)
    ? { name: name.slice(0, -rank.length - 1), number: rank }
    : { name };
}

/** True when the dossier is followed by at least one person */
export function dossierIsFollowed(
  dossierId: DossierSummary["id"],
  followRelations: PitchouState["followRelations"],
): boolean {
  if (!followRelations) return false;
  for (const followedDossiers of followRelations.values()) {
    if (followedDossiers.has(dossierId)) return true;
  }
  return false;
}
