import { normalizeEmail } from "@pitchou/common/stringManipulation.ts";
import type { PersonnesEntreprisesDataInitializer } from "@pitchou/types/demarche-numerique/DossierForSynchronization.ts";
import type { PorteurDeProjetInitializer } from "@pitchou/types/porteurDeProjet.ts";
import type { DossierDemarcheNumerique88444 } from "@pitchou/types/demarche-numerique/Demarche88444.ts";
import type {
  DemarchesSimplifeesAddress,
  DemarchesSimplifeesEtablissement,
  DossierDS88444,
} from "@pitchou/types/demarche-numerique/apiSchema.ts";
import type { ChampDescriptor } from "@pitchou/types/demarche-numerique/schema.ts";
import type { EntrepriseSiret } from "@pitchou/types/database/public/Entreprise.ts";
import { inseeHeadcountRangeLabel } from "../inseeHeadcountRange.ts";
import { getDossierActeurs88444 } from "./getDossierActeurs88444.ts";

function formatPostalAddress(
  address: DemarchesSimplifeesAddress | null | undefined,
): string | undefined {
  if (!address) return undefined;
  const secondLine = [address.postalCode, address.cityName].filter(Boolean).join(" ");
  return [address.streetAddress, secondLine].filter(Boolean).join("\n") || undefined;
}

/**
 * The people of a Démarche Numérique dossier.
 */
export function getPersonnesEntreprisesData88444(
  dossierDS: DossierDS88444,
  pitchouKeyToChampDS: Map<keyof DossierDemarcheNumerique88444, ChampDescriptor["id"]>,
): PersonnesEntreprisesDataInitializer {
  const { demandeur, champs, nomMandataire = "", prenomMandataire = "", usager } = dossierDS;
  const champById = new Map<string | undefined, any>();
  for (const champ of champs) champById.set(champ.id, champ);

  const personneMoraleOuPhysique = champById.get(
    pitchouKeyToChampDS.get("Le demandeur est…"),
  )?.stringValue;
  const phoneContact = champById.get(
    pitchouKeyToChampDS.get("Numéro de téléphone de contact"),
  )?.stringValue;
  const emailContact = champById.get(
    pitchouKeyToChampDS.get("Adresse mail de contact"),
  )?.stringValue;
  const hasMandataire = Boolean(nomMandataire || prenomMandataire);
  const demandeurIdentityEmail = demandeur.email || (hasMandataire ? undefined : usager.email);

  let porteurDeProjet: PorteurDeProjetInitializer;
  let demandeurPersonnePhysique;
  if (personneMoraleOuPhysique === "une personne physique") {
    const email = emailContact || demandeurIdentityEmail;
    const addressChamp = champById.get(pitchouKeyToChampDS.get("Adresse"));
    const role = champById.get(pitchouKeyToChampDS.get("Qualification"))?.stringValue;
    demandeurPersonnePhysique = {
      first_names: demandeur.prenom,
      last_name: demandeur.nom,
      email: email ? normalizeEmail(email) : undefined,
    };
    // dossier.demandeur is the porteur de projet, with or without a mandataire.
    const porteurEmail = emailContact || demandeur.email;
    porteurDeProjet = {
      type: "personne_physique",
      first_names: demandeur.prenom || null,
      last_name: demandeur.nom || null,
      email: porteurEmail ? normalizeEmail(porteurEmail) : null,
      address: formatPostalAddress(addressChamp?.address) ?? null,
      phone: phoneContact || null,
      role: role || null,
    };
  }

  const siretChamp = champById.get(pitchouKeyToChampDS.get("Numéro de SIRET"));
  const etablissement = siretChamp?.etablissement;
  const demandeurPersonneMorale = formatEntreprise(etablissement);

  if (personneMoraleOuPhysique === "une personne morale") {
    // Without etablissement (e.g. API Entreprise unavailable), fall back to the entered SIRET.
    const siret = etablissement?.siret || siretChamp?.stringValue?.replaceAll(/\s/gu, "");
    if (/^\d{14}$/u.test(siret ?? "")) {
      porteurDeProjet = { type: "entreprise", siret: siret as EntrepriseSiret };
    }
  }

  return {
    demandeur_personne_morale: demandeurPersonneMorale,
    demandeur_personne_physique: demandeurPersonnePhysique,
    porteur_de_projet: porteurDeProjet,
    acteurs: getDossierActeurs88444(
      dossierDS,
      (key) => champById.get(pitchouKeyToChampDS.get(key))?.stringValue,
    ),
  };
}

function formatEntreprise(etablissement: DemarchesSimplifeesEtablissement | null | undefined) {
  let demandeurPersonneMorale;
  if (etablissement) {
    const { siret, address, entreprise, libelleNaf, naf } = etablissement;
    const {
      raisonSociale,
      siren,
      formeJuridique,
      dateCreation,
      etatAdministratif,
      capitalSocial,
      codeEffectifEntreprise,
    } = entreprise ?? {};
    demandeurPersonneMorale = {
      siret: siret as EntrepriseSiret,
      legal_name: raisonSociale,
      address: formatPostalAddress(address),
      siren: siren || undefined,
      legal_form: formeJuridique || undefined,
      naf_code: naf || undefined,
      naf_label: libelleNaf || undefined,
      creation_date: dateCreation || undefined,
      admin_status: etatAdministratif || undefined,
      headcount: inseeHeadcountRangeLabel(codeEffectifEntreprise),
      share_capital: capitalSocial && capitalSocial !== "-1" ? capitalSocial : undefined,
      insee_code: address?.cityCode || undefined,
      postal_code: address?.postalCode || undefined,
      department: address?.departmentName || undefined,
      region: address?.regionName || undefined,
    };
  }
  return demandeurPersonneMorale;
}
