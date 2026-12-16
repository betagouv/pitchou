<script lang="ts">
  import Loader from "@pitchou/ui/Loader.svelte";
  import { loadSpeciesCatalogue } from "#lib/especes/activitesMethodesMoyensDePoursuite.ts";

  import ListEspecesProtegees from "./ListEspecesProtegees.svelte";

  const initP = loadSpeciesCatalogue();
</script>

<svelte:head>
  <title>Espèces protégées — Pitchou</title>
</svelte:head>

{#await initP}
  <Loader></Loader>
{:then especes}
  <ListEspecesProtegees {especes} />
{:catch error}
  <div class="fr-alert fr-alert--error fr-mb-3w">
    <h3 class="fr-alert__title">Erreur lors du chargement des espèces protégées :</h3>
    <p>{error.message}</p>
  </div>
{/await}
