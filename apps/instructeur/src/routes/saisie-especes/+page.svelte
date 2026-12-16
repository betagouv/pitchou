<script lang="ts">
  import Loader from "@pitchou/ui/Loader.svelte";
  import SaisieEspeces from "./SaisieEspeces.svelte";
  import {
    importDescriptionMenacesEspecesFromOdsArrayBuffer,
    importDescriptionMenacesEspecesFromURL,
  } from "@pitchou/common/especesUtils.ts";
  import {
    loadEspecesProtegeesList,
    loadActivitesMethodesMoyensDePoursuite,
  } from "#lib/especes/activitesMethodesMoyensDePoursuite.ts";

  function loadReferences() {
    return Promise.all([loadEspecesProtegeesList(), loadActivitesMethodesMoyensDePoursuite()]);
  }
  let initP = $state.raw(loadReferences());
</script>

{#await initP}
  <div role="status"><Loader />Chargement des espèces protégées…</div>
{:then [especesData, actMetTrans]}
  {@const {
    espècesProtégéesParClassification: especesProtegeesParClassification,
    espèceByCD_REF: especeByCD_REF,
  } = especesData}
  {@const {
    activités: activitesParClassificationEtreVivant,
    méthodes: methodesParClassificationEtreVivant,
    moyensDePoursuite: transportsParClassificationEtreVivant,
  } = actMetTrans}
  {@const etresVivantsAtteints = importDescriptionMenacesEspecesFromURL(
    new URL(location.href),
    especeByCD_REF,
    activitesParClassificationEtreVivant,
    methodesParClassificationEtreVivant,
    transportsParClassificationEtreVivant,
  )}
  <SaisieEspeces
    espècesProtégéesParClassification={especesProtegeesParClassification}
    {activitesParClassificationEtreVivant}
    méthodesParClassificationEtreVivant={methodesParClassificationEtreVivant}
    {transportsParClassificationEtreVivant}
    importDescriptionMenacesEspècesFromOds={(odsAB) =>
      importDescriptionMenacesEspecesFromOdsArrayBuffer(
        odsAB,
        especeByCD_REF,
        activitesParClassificationEtreVivant,
        methodesParClassificationEtreVivant,
        transportsParClassificationEtreVivant,
      )}
    oiseauxAtteints={(etresVivantsAtteints && etresVivantsAtteints["oiseau"]) || []}
    faunesNonOiseauxAtteintes={(etresVivantsAtteints && etresVivantsAtteints["faune non-oiseau"]) ||
      []}
    floresAtteintes={(etresVivantsAtteints && etresVivantsAtteints["flore"]) || []}
  />
{:catch}
  <div class="fr-alert fr-alert--error" role="alert">
    <p>Impossible de charger les espèces protégées ou les types d’impact.</p>
    <button class="fr-btn fr-mt-2w" onclick={() => (initP = loadReferences())}>Réessayer</button>
  </div>
{/await}
