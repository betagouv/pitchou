<script lang="ts">
  import type { AssignmentTab } from "./options.ts";
  let { id, tab = $bindable() }: { id: string; tab: AssignmentTab } = $props();

  const tabs = [
    { key: "followers", label: "Instructeurices", icon: "fr-icon-user-line" },
    { key: "groups", label: "Groupes", icon: "fr-icon-team-line" },
  ] as const;

  function navigate(event: KeyboardEvent) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === "Home") tab = "followers";
    else if (event.key === "End") tab = "groups";
    else tab = tab === "groups" ? "followers" : "groups";
    document.querySelector<HTMLButtonElement>(`#${id}-${tab}`)?.focus();
  }
</script>

<div
  class="flex gap-2 border-b border-[color:var(--border-default-grey)] fr-mb-2w"
  role="tablist"
  aria-label="Attribution du dossier"
>
  {#each tabs as item (item.key)}
    <button
      type="button"
      role="tab"
      class="fr-tabs__tab {item.icon} fr-tabs__tab--icon-left"
      id="{id}-{item.key}"
      aria-selected={tab === item.key}
      aria-controls="{id}-panel"
      tabindex={tab === item.key ? 0 : -1}
      onclick={() => (tab = item.key)}
      onkeydown={navigate}>{item.label}</button
    >
  {/each}
</div>

<style>
  .fr-tabs__tab {
    margin: 0 0 -1px;
    padding: 0.5rem 1rem;
    min-height: 2.75rem;
  }
  @media (max-width: 30rem) {
    .fr-tabs__tab {
      padding-inline: 0.5rem;
      font-size: 0.875rem;
    }
    .fr-tabs__tab::before {
      display: none;
    }
  }
</style>
