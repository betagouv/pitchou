import type { Knex } from "knex";

/**
 * Fixes the typos that `20260805120000` copied from the former `.ods` file into
 * `impact_type.activites_onagre`: missing separators (P-70-1), a duplicate (P-70-2), a double
 * space (P-40) and labels that differ from the Onagre `activites` table. The Onagre import matches
 * activities on these labels, so each label must be the exact Onagre one.
 *
 * Splitting P-70-1 keeps only its détention activities: the purchase and transport labels merged
 * into it already belong to P-70-3 and P-70-2.
 *
 * Each update checks the stored value first, so that a value changed since the seed is never
 * silently overwritten: knex runs the migration in a transaction, so a mismatch rolls back every
 * update.
 */

type Correction = {
  identifiant_pitchou: string;
  before: string[];
  after: string[];
};

export const ACTIVITES_ONAGRE_CORRECTIONS: Correction[] = [
  {
    identifiant_pitchou: "P-1",
    before: ["Empoisonnement", "Destruction de spécimens", "Mutilation de spécimens"],
    after: ["Empoisonnement", "Destruction de spécimens", "Mutilation des spécimens"],
  },
  {
    identifiant_pitchou: "P-10",
    before: [
      "Destruction de spécimens",
      "Destruction de spécimens par empoisonnement",
      "Destruction délibérée de spécimens dans le milieu naturel",
      "Mutilation de spécimens",
    ],
    after: [
      "Destruction de spécimens",
      "Destruction de spécimens par empoisonnement",
      "Destruction délibérée de spécimens dans le milieu naturel",
      "Mutilation des spécimens",
    ],
  },
  {
    identifiant_pitchou: "P-20",
    before: [
      "Capture de spécimens",
      "Capture pour conserver en captivité",
      "Ramassage délibéré dans le milieu naturel de spécimens",
      "Transport de spécimens vivants en vue du relâcher dans la nature",
      "Capture pour utiliser comme appât/leurre",
    ],
    after: [
      "Capture de spécimens",
      "Capture pour conserver en captivité",
      "Ramassage délibéré dans le milieu naturel de spécimens",
      "Transport de spécimens vivants en vue du relâcher dans la nature",
      "Capture pour utiliser comme appât / leurre",
    ],
  },
  {
    identifiant_pitchou: "P-2-1",
    before: [
      "Capture de spécimens",
      "Capture pour conserver en captivité",
      "Sauvetage d'oiseaux blessés",
      "Capture pour utiliser comme appât/leurre",
    ],
    after: [
      "Capture de spécimens",
      "Capture pour conserver en captivité",
      "Sauvetage d'oiseaux blessés",
      "Capture pour utiliser comme appât / leurre",
    ],
  },
  {
    identifiant_pitchou: "P-2-2",
    before: [
      "Transport de spécimens vivants en vue du relâcher dans la nature",
      "Transport de spécimens vivants d'un lieu de capture ou d'enlèvement vers un établissement",
      "Transport de spécimens vivants entre deux établissements",
      "Transport de spécimens morts (autres que naturalisés)",
      "Transport de spécimens naturalisés",
    ],
    after: [
      "Transport de spécimens vivants en vue du relâcher dans la nature",
      "Transport de spécimens vivants d’un lieu de capture ou d’enlèvement vers un établissement",
      "Transport de spécimens vivants entre deux établissements",
      "Transport de spécimens morts (autres que naturalisés)",
      "Transport de spécimens naturalisés",
    ],
  },
  {
    identifiant_pitchou: "P-40",
    before: [
      "Perturbation intentionnelle pendant la période d'élevage",
      "Perturbation intentionnelle pendant la période d'hibernation",
      "Perturbation intentionnelle pendant la période de migration",
      "Perturbation intentionnelle pendant la période  de reproduction",
    ],
    after: [
      "Perturbation intentionnelle pendant la période d’élevage",
      "Perturbation intentionnelle pendant la période d'hibernation",
      "Perturbation intentionnelle pendant la période de migration",
      "Perturbation intentionnelle pendant la période de reproduction",
    ],
  },
  {
    identifiant_pitchou: "P-4-1",
    before: ["Destruction de nids", "Destruction d’œufs", "Enlèvement de nids"],
    after: ["Destruction de nids", "Destruction d'œufs", "Enlèvement de nids"],
  },
  {
    identifiant_pitchou: "P-4-2",
    before: [
      "Altération d'aires de repos",
      "Altération de sites de reproduction",
      "Dégradation d'aire de repos",
      "Dégradation de sites de reproduction",
      "Destruction d'aires de repos",
      "Destruction de sites de reproduction",
    ],
    after: [
      "Altération d’aires de repos",
      "Altération de sites de reproduction",
      "Dégradation d'aires de repos",
      "Dégradation de sites de reproduction",
      "Destruction d'aires de repos",
      "Destruction de sites de reproduction",
    ],
  },
  {
    identifiant_pitchou: "P-5",
    before: ["Enlèvement d’œufs"],
    after: ["Enlèvement d'œufs"],
  },
  {
    identifiant_pitchou: "P-6",
    before: [
      "Perturbation intentionnelle pendant la période d'élevage",
      "Perturbation intentionnelle pendant la période de reproduction",
      "Perturbation intentionnelle, effarouchement",
    ],
    after: [
      "Perturbation intentionnelle pendant la période d’élevage",
      "Perturbation intentionnelle pendant la période de reproduction",
      "Perturbation intentionnelle, effarouchement",
    ],
  },
  {
    identifiant_pitchou: "P-60",
    before: [
      "Destruction d'aires de repos",
      "Destruction de sites de reproduction",
      "Détérioration d'aires de repos",
      "Détérioration de sites de reproduction",
      "Altération d'aires de repos",
      "Altération de sites de reproduction",
      "Dégradation d'aire de repos",
      "Dégradation de sites de reproduction",
    ],
    after: [
      "Destruction d'aires de repos",
      "Destruction de sites de reproduction",
      "Détérioration d’aires de repos",
      "Détérioration de sites de reproduction",
      "Altération d’aires de repos",
      "Altération de sites de reproduction",
      "Dégradation d'aires de repos",
      "Dégradation de sites de reproduction",
    ],
  },
  {
    identifiant_pitchou: "P-7",
    before: [
      "Détention de spécimens vivants",
      "Détention de spécimens vivants en vue de la reproduction",
      "Détention de spécimens morts",
      "Naturalisation d'espèces",
      "Utilisation de spécimens vivants pour la fauconnerie",
      "Détention de matériels biologiques",
      "Enlèvement de matériels biologiques",
      "Utilisation de spécimens vivants pour la chasse",
      "Utilisation de matériels biologiques",
      "Prélèvement de matériels biologiques",
      "Utilisation de spécimen morts",
      "Utilisation de spécimens vivants",
    ],
    after: [
      "Détention de spécimens vivants",
      "Détention de spécimens vivants en vue de la reproduction",
      "Détention de spécimens morts",
      "Naturalisation d'espèces",
      "Utilisation de spécimens vivants pour la fauconnerie",
      "Détention de matériels biologiques",
      "Enlèvement de matériel biologique",
      "Utilisation de spécimens vivants pour la chasse",
      "Utilisation de matériels biologiques",
      "Prélèvement de matériel biologique",
      "Utilisation de spécimens morts",
      "Utilisation de spécimens vivants",
    ],
  },
  {
    identifiant_pitchou: "P-70-1",
    before: [
      "Conserver en captivité Détention de spécimens vivants Détention de spécimens morts   Détention de spécimens vivants en vue de la reproduction Achat de spécimens morts (spécimen d'espèces animales)",
      "Transport de spécimens morts (autres qu naturalisés) Transport de spécimens naturalisés",
    ],
    after: [
      "Conserver en captivité",
      "Détention de spécimens vivants",
      "Détention de spécimens morts",
      "Détention de spécimens vivants en vue de la reproduction",
    ],
  },
  {
    identifiant_pitchou: "P-70-2",
    before: [
      "Transport de spécimens vivants d'un lieu de capture ou d'enlèvement vers un établissement",
      "Transport de spécimens morts (autres qu naturalisés)",
      "Transport de spécimens naturalisés",
      "Transport de spécimens vivants d'un lieu de capture ou d'enlèvement vers un établissement",
    ],
    after: [
      "Transport de spécimens vivants d’un lieu de capture ou d’enlèvement vers un établissement",
      "Transport de spécimens morts (autres que naturalisés)",
      "Transport de spécimens naturalisés",
    ],
  },
  {
    identifiant_pitchou: "P-70-3",
    before: [
      "Vente de spécimens morts",
      "Vente de spécimens vivants",
      "Achat de spécimens morts (spécimen d'espèces animales)",
      "Achat de spécimens vivants (spécimen d'espèces animales)",
      "Échange",
      "Achat de matériels biologiques",
      "Vente de matériels biologiques",
      "Colportage de matériels biologiques",
      "Colportage de spécimen morts",
      "Colportage de spécimens vivants",
      "Mise en vente de spécimens morts",
      "Mise en vente de spécimens vivants",
      "Offrir à l'échange",
    ],
    after: [
      "Vente de spécimens morts",
      "Vente de spécimens vivants",
      "Achat de spécimens morts",
      "Achat de spécimens vivants",
      "Échange",
      "Achat de matériels biologiques",
      "Vente de matériels biologiques",
      "Colportage de matériels biologiques",
      "Colportage de spécimens morts",
      "Colportage de spécimens vivants",
      "Mise en vente de spécimens morts",
      "Mise en vente de spécimens vivants",
      "Offrir à l’échange",
    ],
  },
  {
    identifiant_pitchou: "P-8",
    before: [
      "Achat de spécimens morts (spécimen d'espèces animales)",
      "Achat de spécimens vivants (spécimen d'espèces animales)",
      "Mise en vente de spécimens morts",
      "Mise en vente de spécimens vivants",
      "Vente de spécimens morts",
      "Vente de spécimens vivants",
      "Achat de matériels biologiques",
      "Vente de matériels biologiques",
      "Colportage de matériels biologiques",
      "Colportage de spécimen morts",
      "Colportage de spécimens vivants",
    ],
    after: [
      "Achat de spécimens morts",
      "Achat de spécimens vivants",
      "Mise en vente de spécimens morts",
      "Mise en vente de spécimens vivants",
      "Vente de spécimens morts",
      "Vente de spécimens vivants",
      "Achat de matériels biologiques",
      "Vente de matériels biologiques",
      "Colportage de matériels biologiques",
      "Colportage de spécimens morts",
      "Colportage de spécimens vivants",
    ],
  },
  {
    identifiant_pitchou: "P-80",
    before: [
      "Altération",
      "Arrachage – Déracinage",
      "Coupe",
      "Cueillette",
      "Dégradation",
      "Destruction",
      "Enlèvement",
      "Mutilation",
      "Coupe délibérée dans le milieu naturel de spécimen",
      "Cueillette délibérée dans le milieu naturel de spécimen",
      "Déracinage délibéré dans le milieu naturel de spécimen",
    ],
    after: [
      "Altération",
      "Arrachage - Déracinage",
      "Coupe",
      "Cueillette",
      "Dégradation",
      "Destruction",
      "Enlèvement",
      "Mutilation",
      "Coupe délibérée dans le milieu naturel de spécimens",
      "Cueillette délibérée dans le milieu naturel de spécimens",
      "Déracinage délibéré dans le milieu naturel de spécimens",
    ],
  },
  {
    identifiant_pitchou: "P-90",
    before: [
      "Achat (« de spécimen végétaux »)",
      "Colportage",
      "Détention de spécimens morts ou de matériel végétal",
      "Détention de spécimens vivants",
      "Mise en vente",
      "Transport",
      "Utilisation",
      "Vente",
      "Achat de matériels biologiques",
      "Vente de matériels biologiques",
      "Détention de matériels biologiques",
      "Enlèvement de matériels biologiques",
      "Utilisation de matériels biologiques",
      "Prélèvement de matériels biologiques",
      "Utilisation de spécimen morts",
      "Utilisation de spécimens vivants",
    ],
    after: [
      "Achat",
      "Colportage",
      "Détention de spécimens morts ou de matériel végétal",
      "Détention de spécimens vivants",
      "Mise en vente",
      "Transport",
      "Utilisation",
      "Vente",
      "Achat de matériels biologiques",
      "Vente de matériels biologiques",
      "Détention de matériels biologiques",
      "Enlèvement de matériel biologique",
      "Utilisation de matériels biologiques",
      "Prélèvement de matériel biologique",
      "Utilisation de spécimens morts",
      "Utilisation de spécimens vivants",
    ],
  },
];

async function replaceActivites(
  knex: Knex,
  corrections: { identifiant_pitchou: string; from: string[]; to: string[] }[],
) {
  for (const { identifiant_pitchou, from, to } of corrections) {
    const row = await knex("impact_type")
      .select("activites_onagre")
      .where({ identifiant_pitchou })
      .first();
    if (!row || JSON.stringify(row.activites_onagre) !== JSON.stringify(from)) {
      throw new Error(
        `Unexpected activites_onagre for ${identifiant_pitchou}, nothing was changed`,
      );
    }
    await knex("impact_type").where({ identifiant_pitchou }).update({ activites_onagre: to });
  }
}

export async function up(knex: Knex) {
  await replaceActivites(
    knex,
    ACTIVITES_ONAGRE_CORRECTIONS.map(({ identifiant_pitchou, before, after }) => ({
      identifiant_pitchou,
      from: before,
      to: after,
    })),
  );
}

export async function down(knex: Knex) {
  await replaceActivites(
    knex,
    ACTIVITES_ONAGRE_CORRECTIONS.map(({ identifiant_pitchou, before, after }) => ({
      identifiant_pitchou,
      from: after,
      to: before,
    })),
  );
}
