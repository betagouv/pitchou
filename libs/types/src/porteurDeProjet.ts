import type Entreprise from "./database/public/Entreprise.ts";
import type Organisation from "./database/public/Organisation.ts";
import type PersonnePhysique from "./database/public/PersonnePhysique.ts";
import type { PersonnePhysiqueInitializer } from "./database/public/PersonnePhysique.ts";

export type PorteurDeProjetPersonnePhysique = { type: "personne_physique" } & Omit<
  PersonnePhysique,
  "id"
>;
/** Personne morale identified by its SIRET: company, association, local authority… */
export type PorteurDeProjetEntreprise = { type: "entreprise" } & Entreprise;
export type PorteurDeProjetOrganisation = {
  type: "organisation";
  verification_status: "source_declared" | "verified";
} & Omit<Organisation, "id" | "verification_status">;

/** Porteur de projet of a dossier, as read: told apart by its `type`. */
export type PorteurDeProjet =
  | PorteurDeProjetPersonnePhysique
  | PorteurDeProjetEntreprise
  | PorteurDeProjetOrganisation;

export type PorteurDeProjetSummary =
  | Pick<PorteurDeProjetPersonnePhysique, "type" | "first_names" | "last_name">
  | Pick<PorteurDeProjetEntreprise, "type" | "siret" | "legal_name">
  | Pick<PorteurDeProjetOrganisation, "type" | "name">;

/**
 * Porteur de projet of a dossier, as written. An entreprise is only its SIRET: the
 * entreprise itself is stored beforehand. Undefined when the dossier has no porteur.
 */
export type PorteurDeProjetInitializer =
  | ({ type: "personne_physique" } & Omit<PersonnePhysiqueInitializer, "id">)
  | Pick<PorteurDeProjetEntreprise, "type" | "siret">
  | PorteurDeProjetOrganisation
  | undefined;
