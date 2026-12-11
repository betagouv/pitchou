<script lang="ts">
  import { tick } from "svelte";
  import type { ProjetDossier } from "@pitchou/types/projet.ts";

  let {
    dossiers,
    dossierId,
    onSelect,
    labelId,
  }: {
    dossiers: ProjetDossier[];
    dossierId: number;
    onSelect: (id: number) => void;
    /** Id of the visible label naming the selector, read before the current dossier. */
    labelId: string;
  } = $props();
  const current = $derived(dossiers.find((dossier) => dossier.id === dossierId));
  let open = $state(false);
  let root: HTMLDivElement;
  let trigger: HTMLButtonElement;
  let menu: HTMLDivElement | undefined = $state();

  async function openMenu() {
    open = true;
    await tick();
    menu?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  }

  function closeMenu(restoreFocus = false) {
    open = false;
    if (restoreFocus) trigger.focus();
  }

  function onKeydown(event: KeyboardEvent) {
    if (!open || event.defaultPrevented) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu(true);
    } else if (event.key === "Tab") {
      closeMenu();
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const items = Array.from(
        menu?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [],
      );
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? items.length - 1
            : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }
  }
</script>

<svelte:window
  onpointerdown={(event) => {
    if (open && !root.contains(event.target as Node)) closeMenu();
  }}
  onkeydown={onKeydown}
/>

<div class="relative w-fit max-w-full" bind:this={root}>
  <button
    id="active-dossier"
    bind:this={trigger}
    type="button"
    class="dossier-trigger flex max-w-full items-center gap-2 rounded px-2 py-1 text-left"
    aria-labelledby="{labelId} active-dossier-current"
    aria-haspopup="menu"
    aria-expanded={open}
    aria-controls="dossier-switcher-menu"
    onclick={() => (open ? closeMenu() : openMenu())}
    onkeydown={(event) => {
      if (!open && ["ArrowDown", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        void openMenu();
      }
    }}
  >
    <span class="fr-icon-file-text-line fr-icon--sm shrink-0" aria-hidden="true"></span>
    <span id="active-dossier-current" class="min-w-0 break-words">
      {current?.label ?? "Demande du dossier"}
    </span>
    <span
      class="fr-icon-arrow-down-s-line fr-icon--sm shrink-0"
      class:rotate-180={open}
      aria-hidden="true"
    ></span>
  </button>
  {#if open}
    <div
      id="dossier-switcher-menu"
      bind:this={menu}
      role="menu"
      aria-label="Demandes du projet"
      class="absolute left-0 top-[calc(100%+0.5rem)] z-30 max-h-80 w-[28rem] max-w-[calc(100vw-4rem)] overflow-y-auto rounded border border-[var(--border-default-grey)] bg-[var(--background-default-grey)] p-1 shadow-lg"
    >
      {#each dossiers as dossier (dossier.id)}
        <button
          type="button"
          role="menuitemradio"
          aria-checked={dossier.id === dossierId}
          tabindex={dossier.id === dossierId ? 0 : -1}
          class="dossier-option flex w-full items-center gap-3 rounded p-3 text-left"
          onclick={() => {
            closeMenu(true);
            if (dossier.id !== dossierId) onSelect(dossier.id);
          }}
        >
          <span class="min-w-0 flex-1">
            <span class="block break-words">{dossier.label}</span>
            <span class="block text-sm text-[var(--text-mention-grey)]">{dossier.phase}</span>
          </span>
          {#if dossier.id === dossierId}
            <span class="fr-icon-check-line fr-icon--sm shrink-0" aria-hidden="true"></span>
          {/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .dossier-trigger {
    color: var(--text-action-high-blue-france);
    background: var(--background-contrast-grey);
  }
  .dossier-trigger:hover,
  .dossier-option:hover {
    background: var(--background-contrast-grey-hover);
  }
  .dossier-option[aria-checked="true"] {
    color: var(--text-action-high-blue-france);
    background: var(--background-contrast-blue-france);
  }
</style>
