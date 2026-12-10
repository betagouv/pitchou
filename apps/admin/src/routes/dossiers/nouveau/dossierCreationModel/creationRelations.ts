import type { AdminDossierRelationsPayload } from "#lib/actions/adminDossiers.ts";
import { personneMoraleSansSiretPayload } from "../../personneMoraleSansSiret.ts";
import type { DossierCreationModel } from "./state.ts";

const nullable = (value: string) => value.trim() || null;

export function buildCreationRelations(model: DossierCreationModel): AdminDossierRelationsPayload {
  const email = nullable(model.contactEmail);
  const phone = nullable(model.contactPhone);
  if (model.demandeurType === "personne_morale_sans_siret") {
    // Only the contact phone and email are shown: the personne contact fields of a SIRET porteur
    // stay hidden and are never sent.
    const contact = {
      type: "representant" as const,
      last_name: "",
      first_names: "",
      email,
      phone,
      role: null,
    };
    return {
      demandeur_type: "personne_morale_sans_siret",
      demandeur_personne_morale_sans_siret: personneMoraleSansSiretPayload(
        model.personneMoraleSansSiret,
      ),
      demandeur_personne_physique: null,
      demandeur_personne_morale: null,
      identites: email || phone ? [contact] : [],
    };
  }
  const isPhysical = model.demandeurType === "personne_physique";
  const lastName = (isPhysical ? model.physicalLastName : model.personneContactLastName).trim();
  const firstNames = (
    isPhysical ? model.physicalFirstNames : model.personneContactFirstNames
  ).trim();
  const role = nullable(isPhysical ? model.physicalQualification : model.personneContactRole);
  const identity = {
    type: isPhysical ? ("demandeur" as const) : ("representant" as const),
    last_name: lastName,
    first_names: firstNames,
    email,
    phone,
    role,
  };
  if (isPhysical) {
    return {
      demandeur_type: "personne_physique",
      demandeur_personne_physique: {
        last_name: lastName,
        first_names: firstNames,
        email,
        address: physicalAddress(model),
        phone,
        role,
      },
      demandeur_personne_morale: null,
      identites: [identity],
    };
  }
  return {
    demandeur_type: "personne_morale",
    demandeur_personne_physique: null,
    demandeur_personne_morale: {
      siret: model.legalSiret.replaceAll(" ", ""),
      legal_name: null,
      address: null,
      postal_code: null,
      department: null,
      region: null,
    },
    identites: [identity],
  };
}

function physicalAddress(model: DossierCreationModel): string | null {
  if (!model.physicalManualAddress) return nullable(model.physicalAddress);
  const street = [model.physicalStreet, model.physicalCity].filter(Boolean).join(", ");
  const country =
    model.physicalCountry === "Autre pays" ? model.physicalOtherCountry : model.physicalCountry;
  return nullable([street, country].filter(Boolean).join(", "));
}
