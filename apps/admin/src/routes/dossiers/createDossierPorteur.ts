import {
  personneMoraleSansSiretForm,
  personneMoraleSansSiretErrors,
  personneMoraleSansSiretPayload,
  type PersonneMoraleSansSiretForm,
} from "./personneMoraleSansSiret.ts";
import type { AdminDossierMinimalCreationPayload } from "#lib/actions/adminDossiers.ts";
import { legalSiretError } from "./nouveau/dossierCreationModel.ts";

export type PorteurForm = {
  type: "" | "personne_physique" | "entreprise" | "personne_morale_sans_siret";
  lastName: string;
  firstNames: string;
  siret: string;
  personneMoraleSansSiret: PersonneMoraleSansSiretForm;
};
export type PorteurField = keyof PorteurForm;

export const emptyPorteurForm = (): PorteurForm => ({
  type: "",
  lastName: "",
  firstNames: "",
  siret: "",
  personneMoraleSansSiret: personneMoraleSansSiretForm(),
});

/** Id of the input that receives the focus for each field. */
export const porteurFieldIds: Record<Exclude<PorteurField, "personneMoraleSansSiret">, string> = {
  type: "new-porteur-physique",
  lastName: "new-porteur-last-name",
  firstNames: "new-porteur-first-names",
  siret: "new-porteur-siret",
};

/** Errors of the porteur de projet, in display order; empty when it can be created. */
export function porteurFormErrors(form: PorteurForm): Partial<Record<PorteurField, string>> {
  if (form.type === "personne_morale_sans_siret")
    return Object.keys(personneMoraleSansSiretErrors(form.personneMoraleSansSiret)).length > 0
      ? { personneMoraleSansSiret: "Complétez les informations de la personne morale." }
      : {};
  if (!form.type) {
    return { type: "Indiquez si le porteur de projet est une personne physique ou morale." };
  }
  if (form.type === "entreprise") {
    const siret = legalSiretError(form.siret);
    return siret ? { siret } : {};
  }
  return {
    ...(form.lastName.trim() ? {} : { lastName: "Renseignez le nom." }),
    ...(form.firstNames.trim() ? {} : { firstNames: "Renseignez le prénom." }),
  };
}

/** Id of the first invalid input, which receives the focus; undefined when the form is valid. */
export function firstInvalidPorteurFieldId(form: PorteurForm): string | undefined {
  const [field] = Object.keys(porteurFormErrors(form)) as PorteurField[];
  if (field !== "personneMoraleSansSiret") return field && porteurFieldIds[field];
  const [subField] = Object.keys(personneMoraleSansSiretErrors(form.personneMoraleSansSiret));
  return `personne-morale-sans-siret-${subField}`;
}

export function porteurPayload(
  form: PorteurForm,
): AdminDossierMinimalCreationPayload["porteur_de_projet"] {
  if (form.type === "personne_morale_sans_siret")
    return {
      type: "personne_morale_sans_siret",
      ...personneMoraleSansSiretPayload(form.personneMoraleSansSiret),
    };
  return form.type === "entreprise"
    ? { type: "entreprise", siret: form.siret.replaceAll(" ", "") }
    : {
        type: "personne_physique",
        last_name: form.lastName.trim(),
        first_names: form.firstNames.trim(),
      };
}
