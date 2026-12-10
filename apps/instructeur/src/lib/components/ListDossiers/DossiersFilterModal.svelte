<script lang="ts">
  import { onDestroy } from "svelte";
  import type { DossiersQuery } from "./listModel.ts";
  import type { DossiersListOptions } from "@pitchou/types/dossierList.ts";
  import { clearFilters } from "./listModel.ts";
  import DossiersFilterSections from "./DossiersFilterSections.svelte";
  import DossiersEspecesPanel from "./DossiersEspecesPanel.svelte";

  type Props = {
    open: boolean;
    draft: DossiersQuery;
    options?: DossiersListOptions;
    showFilterInstructeurice: boolean;
    showLocalisationScope?: boolean;
    /** Live count of dossiers matching the current draft, shown on the footer button */
    numberResults: number;
    /** The draft's results are still loading, so `numberResults` is not theirs yet */
    resultsPending?: boolean;
    /** The list failed to load, so `numberResults` may not be the draft's */
    resultsUnavailable?: boolean;
    onApply: () => void;
    onClose: () => void;
  };

  let {
    open,
    draft = $bindable(),
    options,
    showFilterInstructeurice,
    showLocalisationScope = true,
    numberResults,
    resultsPending = false,
    resultsUnavailable = false,
    onApply,
    onClose,
  }: Props = $props();

  const resultsLabel = $derived(
    resultsPending
      ? "Calcul des résultats…"
      : resultsUnavailable
        ? "Résultats indisponibles"
        : `Voir ${numberResults} résultat${numberResults > 1 ? "s" : ""}`,
  );

  let dialogElement: HTMLDialogElement | undefined = $state();

  // The drawer is unmounted as it closes, which skips the native return of the focus to the
  // control that opened it, so it is done here.
  const opener = document.activeElement;
  onDestroy(() => {
    if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected)
      opener.focus();
  });

  let panel = $state<"filtres" | "especes">("filtres");
  $effect(() => {
    if (!open) panel = "filtres";
  });

  // Sync the native <dialog> with the controlled `open` prop.
  $effect(() => {
    if (!dialogElement) return;
    if (open && !dialogElement.open) dialogElement.showModal();
    if (!open && dialogElement.open) dialogElement.close();
  });

  function clearAll() {
    draft = clearFilters(draft);
  }
</script>

<!-- Clicking the backdrop (the dialog element itself, outside its content) closes the modal. -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<!-- Right-anchored full-height drawer. Width is roughly a third of the screen, kept wide
     enough that the date range stays on one line and the search placeholder is not
     truncated, and never wider than the viewport. -->
<dialog
  bind:this={dialogElement}
  class="my-0 mr-0 ml-auto h-screen max-h-screen w-[clamp(28rem,33vw,100vw)] max-w-[100vw] border-0 fr-p-0 pitchou-dialog"
  aria-labelledby="filtres-modal-titre"
  onclose={onClose}
  onclick={(event) => {
    if (event.target === dialogElement) onClose();
  }}
>
  <div class="flex flex-col h-full">
    <header
      class="flex items-center justify-between fr-py-2w fr-px-3w border-b border-[color:var(--border-default-grey)]"
    >
      <div class="flex items-center gap-1">
        {#if panel === "especes"}
          <button
            type="button"
            class="fr-btn fr-btn--tertiary-no-outline fr-icon-arrow-left-line"
            onclick={() => (panel = "filtres")}>Revenir à tous les filtres</button
          >
        {/if}
        <h2 id="filtres-modal-titre" class="fr-m-0">
          {panel === "especes" ? "Espèces impactées" : "Tous les filtres"}
        </h2>
      </div>
      <button
        type="button"
        class="fr-btn fr-btn--tertiary-no-outline fr-icon-close-line"
        title="Fermer les filtres"
        onclick={onClose}>Fermer</button
      >
    </header>

    <div class="flex-[1_1_auto] overflow-y-auto fr-py-2w fr-px-3w">
      {#if panel === "especes"}
        <DossiersEspecesPanel bind:draft />
      {:else}
        <DossiersFilterSections
          bind:draft
          {options}
          {showFilterInstructeurice}
          {showLocalisationScope}
          onOpenEspecesDrawer={() => (panel = "especes")}
        />
      {/if}
    </div>

    <footer class="fr-py-2w fr-px-3w border-t border-[color:var(--border-default-grey)]">
      <!-- The list behind the modal drawer is inert, so its own alert may not be heard. -->
      {#if resultsUnavailable && !resultsPending && panel === "filtres"}
        <p class="fr-error-text fr-mt-0 fr-mb-2w" role="alert">
          Le chargement des résultats a échoué.
        </p>
      {/if}
      <div class="flex justify-between gap-4">
        {#if panel === "especes"}
          <button type="button" class="fr-btn ml-auto" onclick={() => (panel = "filtres")}>
            Valider les résultats
          </button>
        {:else}
          <button type="button" class="fr-btn fr-btn--secondary" onclick={clearAll}>
            Tout effacer
          </button>
          <button type="button" class="fr-btn" onclick={onApply}>{resultsLabel}</button>
        {/if}
      </div>
    </footer>
  </div>
</dialog>
