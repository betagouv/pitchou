<script lang="ts">
  import type { EspeceProtegee } from "@pitchou/types/especes.d.ts";
  import type { TaxrefRow } from "@pitchou/ui/taxref/taxrefList.ts";
  import Loader from "@pitchou/ui/Loader.svelte";
  import { loadEspecesProtegeesAdmin } from "#lib/actions/adminEspeces.ts";

  import Modal from "#lib/components/Modal.svelte";
  import SelectorEspece from "./SelectorEspece.svelte";
  import SelectorTaxref from "./SelectorTaxref.svelte";

  type Props = {
    onClose: () => void;
    /** CD_REFs already covered by a modification (flagged in the espece selector). */
    existingCdRefs: Set<string>;
    onSelectExistante: (espece: EspeceProtegee) => void;
    onSelectTaxref: (row: TaxrefRow, isCurrent: () => boolean) => void;
  };

  let { onClose, existingCdRefs, onSelectExistante, onSelectTaxref }: Props = $props();

  let step = $state<"choix" | "selecteur" | "taxref">("choix");

  // A previous dialog can finish saving after this picker opens. Keep the current
  // search mounted while refreshing the protected list shared by both selectors.
  let especes = $state<EspeceProtegee[] | null>(null);
  let error = $state<string | null>(null);

  async function loadSpecies(refs: Set<string>) {
    try {
      const rows = await loadEspecesProtegeesAdmin();
      if (refs !== existingCdRefs) return;
      especes = rows;
      error = null;
    } catch (e) {
      if (refs === existingCdRefs) error = e instanceof Error ? e.message : String(e);
    }
  }

  $effect(() => {
    void loadSpecies(existingCdRefs);
  });

  const protectedCdRefs = $derived(new Set(especes?.map((espece) => espece.CD_REF)));

  const titre = $derived(
    step === "selecteur"
      ? "Modifier une espèce protégée existante"
      : step === "taxref"
        ? "Ajouter une nouvelle espèce protégée"
        : "Ajouter une espèce",
  );

  const sousTitreExistante = $derived(
    especes
      ? `Rechercher une espèce parmi les ${especes.length.toLocaleString("fr-FR")} et la modifier`
      : "Rechercher une espèce protégée et la modifier",
  );
</script>

{#snippet backButton()}
  <button
    type="button"
    class="fr-btn fr-btn--tertiary-no-outline fr-icon-arrow-left-line"
    title="Retour"
    aria-label="Retour"
    onclick={() => (step = "choix")}
  ></button>
{/snippet}

<Modal
  title={titre}
  size={step === "choix" ? "default" : "xlarge"}
  headerStart={step === "choix" ? undefined : backButton}
  {onClose}
>
  {#if error}
    <div class="fr-p-3w">
      <div class="fr-alert fr-alert--error fr-alert--sm" role="alert">
        <p>{error}</p>
      </div>
    </div>
  {/if}
  {#if step === "choix"}
    <div class="flex flex-col gap-3 fr-p-3w">
      <button
        type="button"
        class="flex flex-col gap-1 text-left fr-p-2w border border-[color:var(--border-default-grey)] rounded-lg bg-[var(--background-default-grey)] cursor-pointer hover:bg-[var(--background-alt-grey)]"
        onclick={() => (step = "selecteur")}
      >
        <span class="fr-text--bold">Modifier une espèce protégée existante</span>
        <span class="text-[color:var(--text-mention-grey)] text-[0.875rem]"
          >{sousTitreExistante}</span
        >
      </button>
      <button
        type="button"
        class="flex flex-col gap-1 text-left fr-p-2w border border-[color:var(--border-default-grey)] rounded-lg bg-[var(--background-default-grey)] cursor-pointer hover:bg-[var(--background-alt-grey)]"
        onclick={() => (step = "taxref")}
      >
        <span class="fr-text--bold">Ajouter une nouvelle espèce protégée</span>
        <span class="text-[color:var(--text-mention-grey)] text-[0.875rem]"
          >Rechercher une espèce dans le référentiel TAXREF</span
        >
      </button>
    </div>
  {:else if step === "selecteur"}
    {#if especes}
      <SelectorEspece {especes} {existingCdRefs} onSelect={onSelectExistante} />
    {:else if !error}
      <div class="fr-p-3w"><Loader /></div>
    {/if}
  {:else}
    <SelectorTaxref existingCdRefs={protectedCdRefs} onSelect={onSelectTaxref} />
  {/if}
</Modal>
