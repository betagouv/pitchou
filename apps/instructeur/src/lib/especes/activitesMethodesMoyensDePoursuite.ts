import { store } from "#lib/state/store.svelte.ts";
import { dbRowToEspeceProtegee } from "@pitchou/common/especesUtils.ts";
import { referentielRowsToBundle } from "@pitchou/common/referentielTypeImpactMethodeMoyenDePoursuite.ts";

import type { PitchouState } from "#lib/state/store.svelte.ts";
import type { EspeceProtegee } from "@pitchou/types/especes.d.ts";
import type { default as EspeceProtegeeRow } from "@pitchou/types/database/public/EspeceProtegee.ts";
import type { ReferentielRows } from "@pitchou/common/referentielTypeImpactMethodeMoyenDePoursuite.ts";

// Let users retry a stalled form request instead of waiting for the browser's network timeout.
const referenceTimeout = 20_000;

async function fetchSpecies(withDocuments: boolean): Promise<EspeceProtegeeRow[]> {
  const response = await fetch(
    withDocuments ? "/api/especes-protegees" : "/api/especes-protegees?documents=0",
    withDocuments ? undefined : { signal: AbortSignal.timeout(referenceTimeout) },
  );
  if (!response.ok) throw new Error("Échec du chargement des espèces protégées");
  return response.json();
}

// The public catalogue displays citations. Keep it independent of the smaller form cache.
let catalogue: Promise<EspeceProtegee[]> | undefined;

export function loadSpeciesCatalogue() {
  catalogue ??= fetchSpecies(true)
    .then((rows) => rows.map((row) => dbRowToEspeceProtegee(row)))
    .catch((error) => {
      catalogue = undefined;
      throw error;
    });
  return catalogue;
}

type SpeciesIndex = {
  espècesProtégéesParClassification: NonNullable<PitchouState["espècesProtégéesParClassification"]>;
  espèceByCD_REF: NonNullable<PitchouState["espèceByCD_REF"]>;
};

let pendingSpecies: Promise<SpeciesIndex> | undefined;

export async function loadEspecesProtegeesList(): Promise<SpeciesIndex> {
  if (store.espècesProtégéesParClassification && store.espèceByCD_REF) {
    const {
      espècesProtégéesParClassification: especesProtegeesParClassification,
      espèceByCD_REF: especeByCD_REF,
    } = store;

    return {
      espècesProtégéesParClassification: especesProtegeesParClassification,
      espèceByCD_REF: especeByCD_REF,
    };
  }

  pendingSpecies ??= loadSpeciesIndex().finally(() => {
    pendingSpecies = undefined;
  });
  return pendingSpecies;
}

async function loadSpeciesIndex(): Promise<SpeciesIndex> {
  const rows = await fetchSpecies(false);
  const especesProtegeesParClassification: NonNullable<
    PitchouState["espècesProtégéesParClassification"]
  > = {
    oiseau: [],
    "faune non-oiseau": [],
    flore: [],
  };
  const especeByCD_REF: NonNullable<PitchouState["espèceByCD_REF"]> = new Map();

  for (const row of rows) {
    const espece: EspeceProtegee = Object.freeze(dbRowToEspeceProtegee(row));
    const { classification } = espece;

    const especes = especesProtegeesParClassification[classification] || [];
    especes.push(espece);
    especeByCD_REF.set(espece["CD_REF"], espece);

    especesProtegeesParClassification[classification] = especes;
  }

  store.espècesProtégéesParClassification = especesProtegeesParClassification;
  store.espèceByCD_REF = especeByCD_REF;

  return {
    espècesProtégéesParClassification: especesProtegeesParClassification,
    espèceByCD_REF: especeByCD_REF,
  };
}

/**
 * Loads the referential of types d'impact, méthodes and moyens de poursuite from the database.
 *
 * Returns:
 * - activités: Map indexed by espèce classification (oiseau, faune non-oiseau, flore) containing the threatening activities indexed by their identifiant Pitchou
 * - méthodes: Map indexed by espèce classification containing the threatening methods indexed by their code
 * - moyensDePoursuite: Map indexed by espèce classification containing the threatening means of pursuit indexed by their code
 *
 * @remarks
 * - The function uses a cache in the store to avoid unnecessary reloads. Keep it: the objects it
 *   hands out are what the `<select>`s bind to, and the impacted-espèce importer resolves impacts
 *   to those same instances.
 *
 * @see {@link https://dd.eionet.europa.eu/schemas/habides-2.0/derogations.xsd}
 * Reference of the XML schema of the Habides 2.0 directive, defining the activity types.
 */
export async function loadActivitesMethodesMoyensDePoursuite(): Promise<
  NonNullable<PitchouState["ActivitésMéthodesMoyensDePoursuite"]>
> {
  if (store.ActivitésMéthodesMoyensDePoursuite) {
    return store.ActivitésMéthodesMoyensDePoursuite;
  }

  const ret = referentielRowsToBundle(await loadReferentielRows());

  store.ActivitésMéthodesMoyensDePoursuite = ret;

  return ret;
}

// Cached as a promise so concurrent callers share one request. Not in the store: the rows are
// immutable reference data, and what the rest of the app reads is the bundle above.
let referentielRowsP: Promise<ReferentielRows> | undefined;

/**
 * The referential rows as the API serves them, before they are indexed into the bundle.
 *
 * The référentiel page reads them rather than the bundle because two columns do not survive the
 * conversion: the Onagre correspondence list, and the European code of a méthode or d'un moyen de
 * poursuite. Everything the saisie form needs is in the bundle; everything the specification says
 * is in the rows.
 */
export function loadReferentielRows(): Promise<ReferentielRows> {
  if (!referentielRowsP) {
    referentielRowsP = fetch("/api/referentiel-type-impact-methode-moyen-de-poursuite", {
      signal: AbortSignal.timeout(referenceTimeout),
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error(
            `Échec du chargement du référentiel des types d'impact (${response.status})`,
          );
        }
        return response.json();
      })
      .catch((error) => {
        // Don't keep a rejected promise cached
        referentielRowsP = undefined;
        throw error;
      });
  }

  return referentielRowsP;
}
