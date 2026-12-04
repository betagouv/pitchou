import type { Knex } from "knex";
import type {
  PorteurDeProjet,
  PorteurDeProjetEntreprise,
  PorteurDeProjetPersonnePhysique,
  PorteurDeProjetPersonneMoraleSansSiret,
} from "@pitchou/types/porteurDeProjet.ts";

const personnePhysiqueColumns = [
  "first_names",
  "last_name",
  "email",
  "address",
  "phone",
  "role",
] as const;
const entrepriseColumns = [
  "siret",
  "legal_name",
  "address",
  "siren",
  "legal_form",
  "naf_code",
  "naf_label",
  "creation_date",
  "admin_status",
  "headcount",
  "share_capital",
  "insee_code",
  "postal_code",
  "department",
  "region",
] as const;
const personneMoraleSansSiretColumns = ["name", "address", "siren"] as const;

// Flat columns of the porteur, gathered back into one object by `withPorteurDeProjet`.
export const porteurDeProjetColumns = [
  "porteur_de_projet.personne_physique as porteur_personne_physique",
  "porteur_de_projet.personne_morale as porteur_personne_morale",
  "porteur_de_projet.personne_morale_sans_siret as porteur_personne_morale_sans_siret",
  ...personnePhysiqueColumns.map((column) => `porteur_pp.${column} as porteur_pp_${column}`),
  ...entrepriseColumns.map(
    (column) => `porteur_entreprise.${column} as porteur_entreprise_${column}`,
  ),
  ...personneMoraleSansSiretColumns.map(
    (column) => `porteur_sans_siret.${column} as porteur_sans_siret_${column}`,
  ),
];

export function joinPorteurDeProjet<T extends Knex.QueryBuilder>(query: T): T {
  query
    .leftJoin("porteur_de_projet", "porteur_de_projet.id", "dossier.porteur_de_projet")
    .leftJoin(
      "personne_physique as porteur_pp",
      "porteur_pp.id",
      "porteur_de_projet.personne_physique",
    )
    .leftJoin(
      "entreprise as porteur_entreprise",
      "porteur_entreprise.siret",
      "porteur_de_projet.personne_morale",
    )
    .leftJoin(
      "personne_morale_sans_siret as porteur_sans_siret",
      "porteur_sans_siret.id",
      "porteur_de_projet.personne_morale_sans_siret",
    );
  return query;
}

function takeColumns(row: Record<string, unknown>, prefix: string, columns: readonly string[]) {
  return Object.fromEntries(
    columns.map((column) => {
      const value = row[`${prefix}${column}`] ?? null;
      delete row[`${prefix}${column}`];
      return [column, value];
    }),
  );
}

/** Replaces the flat porteur columns of a row by its `porteur_de_projet` object. */
export function withPorteurDeProjet<T extends object>(
  dossier: T,
): T & { porteur_de_projet: PorteurDeProjet | null } {
  const row = dossier as Record<string, unknown>;
  const personnePhysique = takeColumns(row, "porteur_pp_", personnePhysiqueColumns);
  const entreprise = takeColumns(row, "porteur_entreprise_", entrepriseColumns);
  const personneMoraleSansSiret = takeColumns(
    row,
    "porteur_sans_siret_",
    personneMoraleSansSiretColumns,
  );
  const isEntreprise = row.porteur_personne_morale != null;
  const isPersonnePhysique = row.porteur_personne_physique != null;
  const isPersonneMoraleSansSiret = row.porteur_personne_morale_sans_siret != null;
  delete row.porteur_personne_morale;
  delete row.porteur_personne_physique;
  delete row.porteur_personne_morale_sans_siret;
  row.porteur_de_projet = isEntreprise
    ? ({ type: "entreprise", ...entreprise } as PorteurDeProjetEntreprise)
    : isPersonnePhysique
      ? ({ type: "personne_physique", ...personnePhysique } as PorteurDeProjetPersonnePhysique)
      : isPersonneMoraleSansSiret
        ? ({
            type: "personne_morale_sans_siret",
            ...personneMoraleSansSiret,
          } as PorteurDeProjetPersonneMoraleSansSiret)
        : null;
  return dossier as T & { porteur_de_projet: PorteurDeProjet | null };
}
