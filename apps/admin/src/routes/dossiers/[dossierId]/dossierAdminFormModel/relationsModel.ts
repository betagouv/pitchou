import {
  personneMoraleSansSiretForm,
  personneMoraleSansSiretPayload,
} from "../../personneMoraleSansSiret.ts";
import type {
  AdminDossierDetail,
  AdminDossierIdentite,
  AdminDossierRelationsPayload,
  AdminIdentiteDossierType,
} from "#lib/actions/adminDossiers.ts";
import { acteurOf, demandeurActeur, identiteOf } from "#lib/dossierActeurs.ts";

export type DemandeurType = "personne_physique" | "personne_morale" | "personne_morale_sans_siret";
export type IdentityFormModel = {
  lastName: string;
  firstNames: string;
  email: string;
  phone: string;
  role: string;
};

type DossierAdminRelationsModel = ReturnType<typeof createDossierAdminRelationsModel>;

const text = (value: unknown) => (typeof value === "string" ? value : "");
const nullableText = (value: string) => value.trim() || null;

const emptyIdentity = (): IdentityFormModel => ({
  lastName: "",
  firstNames: "",
  email: "",
  phone: "",
  role: "",
});

function identity(value: AdminDossierIdentite | undefined): IdentityFormModel {
  if (!value) return emptyIdentity();
  return {
    lastName: text(value.last_name),
    firstNames: text(value.first_names),
    email: text(value.email),
    phone: text(value.phone),
    role: text(value.role),
  };
}

export function createDossierAdminRelationsModel(detail: AdminDossierDetail) {
  const porteur = detail.porteur_de_projet;
  const personnePhysique = porteur?.type === "personne_physique" ? porteur : null;
  const personneMorale = porteur?.type === "entreprise" ? porteur : null;
  const demandeurIdentity =
    identiteOf("demandeur", demandeurActeur(detail)) ??
    (personnePhysique
      ? {
          type: "demandeur" as const,
          last_name: personnePhysique.last_name,
          first_names: personnePhysique.first_names,
          email: personnePhysique.email,
          phone: null,
          role: null,
        }
      : undefined);
  const mandataire = identiteOf("mandataire", acteurOf(detail, "mandataire"));
  const personneContact = identiteOf("representant", acteurOf(detail, "personne_contact"));
  const demandeurType: DemandeurType =
    porteur?.type === "personne_morale_sans_siret"
      ? "personne_morale_sans_siret"
      : personneMorale
        ? "personne_morale"
        : "personne_physique";

  return {
    demandeurType,
    personneMoraleSansSiret: personneMoraleSansSiretForm(
      porteur?.type === "personne_morale_sans_siret" ? porteur : null,
    ),
    hasDemandeurIdentity: !!demandeurIdentity,
    demandeurIdentity: identity(demandeurIdentity),
    personnePhysique: {
      address: text(personnePhysique?.address),
      phone: text(personnePhysique?.phone),
      role: text(personnePhysique?.role),
    },
    personneMorale: {
      siret: text(personneMorale?.siret),
      legalName: text(personneMorale?.legal_name),
      address: text(personneMorale?.address),
      postalCode: text(personneMorale?.postal_code),
      department: text(personneMorale?.department),
      region: text(personneMorale?.region),
    },
    hasMandataire: !!mandataire,
    mandataire: identity(mandataire),
    hasPersonneContact: !!personneContact,
    personneContact: identity(personneContact),
  };
}

function buildIdentity(
  type: AdminIdentiteDossierType,
  value: IdentityFormModel,
): AdminDossierIdentite {
  return {
    type,
    last_name: nullableText(value.lastName),
    first_names: nullableText(value.firstNames),
    email: nullableText(value.email),
    phone: nullableText(value.phone),
    role: nullableText(value.role),
  };
}

export function buildDossierRelations(
  model: DossierAdminRelationsModel,
): AdminDossierRelationsPayload {
  const identites: AdminDossierIdentite[] = [];
  if (model.demandeurType === "personne_physique" || model.hasDemandeurIdentity) {
    identites.push(buildIdentity("demandeur", model.demandeurIdentity));
  }
  if (model.hasMandataire) identites.push(buildIdentity("mandataire", model.mandataire));
  if (model.hasPersonneContact) {
    identites.push(buildIdentity("representant", model.personneContact));
  }

  const base = {
    identites,
  };
  if (model.demandeurType === "personne_morale_sans_siret") {
    return {
      ...base,
      demandeur_type: "personne_morale_sans_siret",
      demandeur_personne_morale_sans_siret: personneMoraleSansSiretPayload(
        model.personneMoraleSansSiret,
      ),
      demandeur_personne_physique: null,
      demandeur_personne_morale: null,
    };
  }
  if (model.demandeurType === "personne_physique") {
    return {
      ...base,
      demandeur_type: "personne_physique",
      demandeur_personne_physique: {
        last_name: model.demandeurIdentity.lastName.trim(),
        first_names: model.demandeurIdentity.firstNames.trim(),
        email: nullableText(model.demandeurIdentity.email),
        address: nullableText(model.personnePhysique.address),
        phone: nullableText(model.personnePhysique.phone),
        role: nullableText(model.personnePhysique.role),
      },
      demandeur_personne_morale: null,
    };
  }

  return {
    ...base,
    demandeur_type: "personne_morale",
    demandeur_personne_physique: null,
    demandeur_personne_morale: {
      siret: model.personneMorale.siret.trim(),
      legal_name: nullableText(model.personneMorale.legalName),
      address: nullableText(model.personneMorale.address),
      postal_code: nullableText(model.personneMorale.postalCode),
      department: nullableText(model.personneMorale.department),
      region: nullableText(model.personneMorale.region),
    },
  };
}
