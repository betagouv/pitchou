<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import type { DossierWorkspace } from "@pitchou/types/projet.ts";
  import { fetchDossierWorkspace } from "./projet.ts";
  import ProjetDossierSwitcher from "./ProjetDossierSwitcher.svelte";
  import { ICON_CLASS, LABEL_CLASS, ROW_CLASS } from "./fieldLayout.ts";

  let { dossierId }: { dossierId: number } = $props();

  let dossiers = $state<DossierWorkspace["dossiers"]>([]);
  let failed = $state(false);

  $effect(() => {
    const controller = new AbortController();
    dossiers = [];
    failed = false;
    void fetchDossierWorkspace(dossierId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) dossiers = result.dossiers;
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

<!-- The other dossiers only help to switch, so a failure stays discreet. -->
{#if failed}
  <p class="fr-hint-text">Les autres demandes du projet n’ont pas pu être chargées.</p>
{/if}
{#if dossiers.length > 1}
  <div class={ROW_CLASS}>
    <label id="active-dossier-label" class={LABEL_CLASS} for="active-dossier">
      <span class="fr-icon-links-line {ICON_CLASS}" aria-hidden="true"></span>
      Demandes du projet
    </label>
    <ProjetDossierSwitcher
      {dossiers}
      {dossierId}
      onSelect={select}
      labelId="active-dossier-label"
    />
  </div>
{/if}
