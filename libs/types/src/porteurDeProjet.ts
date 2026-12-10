import type Entreprise from "./database/public/Entreprise.ts";
import type PersonneMoraleSansSiret from "./database/public/PersonneMoraleSansSiret.ts";
import type PersonnePhysique from "./database/public/PersonnePhysique.ts";
import type { PersonnePhysiqueInitializer } from "./database/public/PersonnePhysique.ts";

export type PorteurDeProjetPersonnePhysique = { type: "personne_physique" } & Omit<
  PersonnePhysique,
  "id"
>;
/** Personne morale identified by its SIRET: company, association, local authority… */
export type PorteurDeProjetEntreprise = { type: "entreprise" } & Entreprise;
/** Personne morale whose SIRET is unknown: kept per dossier, with an optional SIREN. */
export type PorteurDeProjetPersonneMoraleSansSiret = {
  type: "personne_morale_sans_siret";
} & Omit<PersonneMoraleSansSiret, "id">;

/** Porteur de projet of a dossier, as read: told apart by its `type`. */
export type PorteurDeProjet =
  | PorteurDeProjetPersonnePhysique
  | PorteurDeProjetEntreprise
  | PorteurDeProjetPersonneMoraleSansSiret;

/** The porteur an administrator may set on an Onagre dossier: a personne morale only. */
export type AdminPorteurUpdate =
  | PorteurDeProjetPersonneMoraleSansSiret
  | Pick<PorteurDeProjetEntreprise, "type" | "siret">;

export type PorteurDeProjetSummary =
  | Pick<PorteurDeProjetPersonnePhysique, "type" | "first_names" | "last_name">
  | Pick<PorteurDeProjetEntreprise, "type" | "siret" | "legal_name">
  | Pick<PorteurDeProjetPersonneMoraleSansSiret, "type" | "name">;

/**
 * Porteur de projet of a dossier, as written. An entreprise is only its SIRET: the
 * entreprise itself is stored beforehand. Undefined when the dossier has no porteur.
 */
export type PorteurDeProjetInitializer =
  | ({ type: "personne_physique" } & Omit<PersonnePhysiqueInitializer, "id">)
  | Pick<PorteurDeProjetEntreprise, "type" | "siret">
  | PorteurDeProjetPersonneMoraleSansSiret
  | undefined;
