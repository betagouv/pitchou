<script lang="ts">
  import type { InstructionGroup } from "@pitchou/types/capabilities.ts";
  import { groupOption } from "./options.ts";
  import AssignmentCombobox from "./AssignmentCombobox.svelte";

  type Props = {
    id: string;
    groups: InstructionGroup[];
    selected: Set<string>;
    saving: boolean;
  };
  let { id, groups, selected, saving }: Props = $props();
  const assigned = $derived(groups.filter((group) => selected.has(group.id)));
  const keepLastGroup = $derived(assigned.length === 1 && groups.some((group) => group.assigned));
  const available = $derived(groups.filter((group) => !selected.has(group.id)).map(groupOption));
</script>

<p id="{id}-help" class="fr-mb-0">
  Ajoutez ou retirez des groupes qui pourront instruire ce dossier.
</p>
<AssignmentCombobox
  {id}
  tab="groups"
  candidates={available}
  disabled={saving || available.length === 0}
  describedBy="{id}-help"
  onSelect={(value) => selected.add(value)}
/>
<section class="flex min-h-0 flex-1 flex-col" aria-labelledby="{id}-title">
  <h3 id="{id}-title" class="fr-h5 flex items-center gap-2 fr-mb-1w">
    <span
      class="fr-icon-team-line fr-icon--sm text-[color:var(--text-action-high-blue-france)]"
      aria-hidden="true"
    ></span>
    Groupes pouvant instruire le dossier
  </h3>
  {#if assigned.length === 0}
    <p class="fr-text--sm fr-mb-0">Aucun groupe instructeur n’est attribué à ce dossier.</p>
  {:else}
    <ul
      class="min-h-0 list-none overflow-y-auto border border-[color:var(--border-default-grey)] fr-m-0 fr-p-0"
      aria-live="polite"
    >
      {#each assigned as group (group.id)}
        <li
          class="flex min-h-12 items-center justify-between gap-4 border-b border-[color:var(--border-default-grey)] fr-py-1w fr-px-2w last:border-b-0"
        >
          <span class="min-w-0 [overflow-wrap:anywhere]">{group.name}</span>
          {#if !keepLastGroup}
            <button
              type="button"
              class="fr-btn fr-btn--tertiary-no-outline fr-btn--sm fr-icon-close-line flex-none"
              title="Retirer {group.name}"
              aria-label="Retirer {group.name}"
              disabled={saving}
              onclick={() => selected.delete(group.id)}
            ></button>
          {/if}
        </li>
      {/each}
    </ul>
    {#if keepLastGroup}
      <p class="fr-hint-text fr-mt-1w fr-mb-0">
        Le dossier doit rester attribué à au moins un groupe instructeur.
      </p>
    {/if}
  {/if}
</section>
