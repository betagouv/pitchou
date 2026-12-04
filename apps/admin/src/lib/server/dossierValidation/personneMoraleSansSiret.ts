import { error } from "@sveltejs/kit";
import { isPersonneMoraleSansSiret } from "@pitchou/common/personneMoraleSansSiret.ts";
import type { PorteurDeProjetPersonneMoraleSansSiret } from "@pitchou/types/porteurDeProjet.ts";
import { rejectUnknownProperties } from "../requestValidation";

const properties = new Set(["name", "address", "siren"]);

export function parsePersonneMoraleSansSiret(
  raw: unknown,
): Omit<PorteurDeProjetPersonneMoraleSansSiret, "type"> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    error(400, "Les informations de la personne morale sont requises.");
  const value = raw as Record<string, unknown>;
  rejectUnknownProperties(value, properties);
  const porteur = { ...value, type: "personne_morale_sans_siret" };
  if (!isPersonneMoraleSansSiret(porteur))
    error(
      400,
      "La personne morale sans SIRET attend un nom, une adresse et un SIREN à 9 chiffres, ces deux derniers pouvant être nuls.",
    );
  const { type: _type, ...fields } = porteur;
  return fields;
}
