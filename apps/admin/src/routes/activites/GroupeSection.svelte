<script lang="ts">
  import { can } from "#lib/access.svelte.ts";
  import type { ActiviteWithLabels, GroupeSection } from "./activitesModel.ts";
  import ActiviteCard from "./ActiviteCard.svelte";

  type Props = {
    section: GroupeSection;
    onSelect: (item: ActiviteWithLabels) => void;
    onUpdateGroupe: (
      code: string,
      label: string,
      color: string,
      isCurrent: () => boolean,
    ) => Promise<void>;
  };

  let { section, onSelect, onUpdateGroupe }: Props = $props();

  const HEX_COLOR = /^#[0-9a-f]{6}$/u;

  // Each edit owns only the fields the admin changed. Untouched fields follow the last save.
  type Draft = { label?: string; color?: string };
  let editing = $state<Draft | null>(null);
  let saving = $state.raw<Draft | null>(null);
  const draftLabel = $derived(editing?.label ?? section.groupe.label);
  const draftColor = $derived(editing?.color ?? section.groupe.color);

  const normalizedColor = $derived(draftColor.trim().toLowerCase());
  const colorValid = $derived(HEX_COLOR.test(normalizedColor));

  function startEditing() {
    editing = {};
  }

  async function saveGroupe() {
    const label = draftLabel.trim();
    if (saving || !editing || !label || !colorValid) return;
    if (label === section.groupe.label && normalizedColor === section.groupe.color) {
      editing = null;
      return;
    }
    const draft = editing;
    const isCurrent = () => editing === draft;
    saving = draft;
    try {
      await onUpdateGroupe(section.groupe.code, label, normalizedColor, isCurrent);
      if (isCurrent()) editing = null;
    } catch {
      // The page displays the error; the header stays in edit mode for another try.
    } finally {
      saving = null;
    }
  }
</script>

<section
  class="overflow-hidden rounded-xl border border-[color:var(--border-default-grey)] bg-[var(--background-lifted-grey)]"
  aria-label="Groupe {section.groupe.label}"
  style="--groupe-color: {section.groupe.color}"
>
  <header
    class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border-default-grey)] px-4 py-3"
  >
    {#if editing}
      {@const draft = editing}
      <form
        class="flex grow flex-wrap items-center gap-2"
        onsubmit={(event) => {
          event.preventDefault();
          saveGroupe();
        }}
      >
        <input
          class="fr-input max-w-[24rem]"
          type="text"
          aria-label="Nouveau nom du groupe"
          disabled={saving === editing}
          value={draftLabel}
          oninput={(event) => (draft.label = event.currentTarget.value)}
        />
        <input
          type="color"
          class="size-10 shrink-0 cursor-pointer rounded border border-solid border-[color:var(--border-default-grey)] bg-transparent p-0.5"
          aria-label="Couleur du groupe"
          disabled={saving === editing}
          value={colorValid ? normalizedColor : section.groupe.color}
          oninput={(event) => (draft.color = event.currentTarget.value)}
        />
        <input
          class="fr-input w-28"
          type="text"
          aria-label="Code hexadécimal de la couleur du groupe"
          disabled={saving === editing}
          value={draftColor}
          oninput={(event) => (draft.color = event.currentTarget.value)}
        />
        <button
          type="submit"
          class="fr-btn fr-btn--sm"
          disabled={!!saving || !draftLabel.trim() || !colorValid}
        >
          Enregistrer
        </button>
        <button
          type="button"
          class="fr-btn fr-btn--sm fr-btn--secondary"
          onclick={() => (editing = null)}
        >
          Annuler
        </button>
      </form>
    {:else}
      <span class="size-2.5 shrink-0 rounded-full bg-[var(--groupe-color)]" aria-hidden="true"
      ></span>
      <h2 class="m-0 text-base font-semibold">{section.groupe.label}</h2>
      <button
        type="button"
        class="fr-btn fr-btn--sm fr-btn--tertiary-no-outline fr-icon-pencil-line"
        title="Modifier le groupe"
        aria-label="Modifier le groupe « {section.groupe.label} »"
        disabled={!can("admin:activites:manage")}
        onclick={startEditing}
      ></button>
      <span
        class="ml-auto rounded bg-[var(--background-contrast-grey)] px-2 py-0.5 text-xs text-[var(--text-mention-grey)]"
      >
        {section.activites.length}
        {section.activites.length > 1 ? "activités" : "activité"}
      </span>
    {/if}
  </header>

  <div class="grid gap-3 p-3 md:grid-cols-2">
    {#if section.activites.length === 0}
      <p class="!m-0 text-sm italic text-[color:var(--text-default-grey)]">
        Aucune activité dans ce groupe.
      </p>
    {/if}
    {#each section.activites as item (item.activite.code)}
      <ActiviteCard {item} color={section.groupe.color} {onSelect} />
    {/each}
  </div>
</section>
