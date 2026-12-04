<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import type { DossierWorkspace } from "@pitchou/types/dossierDemandes.ts";
  import { fetchDossierWorkspace } from "./demandes.ts";
  import DemandeSwitcher from "./DemandeSwitcher.svelte";
  import { ICON_CLASS, LABEL_CLASS, ROW_CLASS } from "./fieldLayout.ts";

  let { dossierId }: { dossierId: number } = $props();

  let demandes = $state<DossierWorkspace["demandes"]>([]);
  let errorMessage = $state("");

  $effect(() => {
    const controller = new AbortController();
    demandes = [];
    errorMessage = "";
    void fetchDossierWorkspace(dossierId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) demandes = result.demandes;
      })
      .catch((error) => {
        if (!controller.signal.aborted) errorMessage = error.message;
      });
    return () => controller.abort();
  });

  function select(id: number) {
    const url = new URL(page.url.href);
    url.pathname = `/dossier/${id}`;
    void goto(url);
  }
</script>

{#if errorMessage}
  <p role="alert" class="fr-error-text">{errorMessage}</p>
{/if}
{#if demandes.length > 1}
  <div class={ROW_CLASS}>
    <label id="active-demande-label" class={LABEL_CLASS} for="active-demande">
      <span class="fr-icon-links-line {ICON_CLASS}" aria-hidden="true"></span>
      Autres dossiers liés au projet
    </label>
    <DemandeSwitcher {demandes} {dossierId} onSelect={select} labelId="active-demande-label" />
  </div>
{/if}
