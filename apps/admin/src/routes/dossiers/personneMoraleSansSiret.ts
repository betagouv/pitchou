import type { PorteurDeProjetPersonneMoraleSansSiret } from "@pitchou/types/porteurDeProjet.ts";

export type PersonneMoraleSansSiretForm = ReturnType<typeof personneMoraleSansSiretForm>;
export type PersonneMoraleSansSiretField = keyof PersonneMoraleSansSiretForm;

export function personneMoraleSansSiretForm(
  value?: Omit<PorteurDeProjetPersonneMoraleSansSiret, "type"> | null,
) {
  return {
    name: value?.name ?? "",
    address: value?.address ?? "",
    siren: value?.siren ?? "",
  };
}

export function personneMoraleSansSiretErrors(
  value: PersonneMoraleSansSiretForm,
): Partial<Record<PersonneMoraleSansSiretField, string>> {
  return {
    ...(value.name.trim() ? {} : { name: "Renseignez le nom de la personne morale." }),
    ...(value.siren.trim() && !/^\d{9}$/u.test(value.siren.replaceAll(" ", ""))
      ? { siren: "Le numéro de SIREN doit contenir 9 chiffres." }
      : {}),
  };
}

export function personneMoraleSansSiretPayload(
  value: PersonneMoraleSansSiretForm,
): Omit<PorteurDeProjetPersonneMoraleSansSiret, "type"> {
  return {
    name: value.name.trim(),
    address: value.address.trim() || null,
    siren: value.siren.replaceAll(" ", "") || null,
  };
}
