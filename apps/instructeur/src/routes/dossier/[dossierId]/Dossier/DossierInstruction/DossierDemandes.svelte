<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import type { DossierWorkspace } from "@pitchou/types/dossierDemandes.ts";
  import { fetchDossierWorkspace } from "./demandes.ts";
  import DemandeSwitcher from "./DemandeSwitcher.svelte";
  import { ICON_CLASS, LABEL_CLASS, ROW_CLASS } from "./fieldLayout.ts";

  let { dossierId }: { dossierId: number } = $props();

  let demandes = $state<DossierWorkspace["demandes"]>([]);
  let failed = $state(false);

  $effect(() => {
    const controller = new AbortController();
    demandes = [];
    failed = false;
    void fetchDossierWorkspace(dossierId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) demandes = result.demandes;
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.error(error);
        failed = true;
      });
    return () => controller.abort();
  });

  function select(id: number) {
    const url = new URL(page.url.href);
    url.pathname = `/dossier/${id}`;
    void goto(url);
  }
</script>

<!-- The other demandes only help to switch, so a failure stays discreet. -->
{#if failed}
  <p class="fr-hint-text">Les autres demandes du projet n’ont pas pu être chargées.</p>
{/if}
{#if demandes.length > 1}
  <div class={ROW_CLASS}>
    <label id="active-demande-label" class={LABEL_CLASS} for="active-demande">
      <span class="fr-icon-links-line {ICON_CLASS}" aria-hidden="true"></span>
      Demandes du projet
    </label>
    <DemandeSwitcher {demandes} {dossierId} onSelect={select} labelId="active-demande-label" />
  </div>
{/if}
