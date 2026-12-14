<script lang="ts">
  import { removeAccents } from "@pitchou/common/stringManipulation.ts";
  import { labels, type AssignmentOption, type AssignmentTab } from "./options.ts";

  type Props = {
    id: string;
    tab: AssignmentTab;
    candidates: AssignmentOption[];
    disabled?: boolean;
    describedBy?: string;
    onSelect: (value: string) => void;
  };

  let { id, tab, candidates, disabled = false, describedBy, onSelect }: Props = $props();

  const copy = $derived(labels[tab]);
  let root: HTMLElement | undefined = $state();
  let input: HTMLInputElement | undefined = $state();
  let query = $state("");
  let open = $state(false);
  let activeIndex: number | null = $state(null);

  const listboxId = $derived(`${id}-listbox`);
  const filteredCandidates = $derived.by(() => {
    const searchParts = normalize(query).split(/\s+/u).filter(Boolean);
    if (searchParts.length === 0) return candidates;

    return candidates.filter((candidate) => {
      const searchableText = normalize(
        [candidate.title, candidate.detail, candidate.keywords].filter(Boolean).join(" "),
      );
      return searchParts.every((part) => searchableText.includes(part));
    });
  });

  function normalize(value: string) {
    return removeAccents(value).toLocaleLowerCase("fr").trim();
  }

  function showCandidates() {
    if (disabled || candidates.length === 0) return;
    open = true;
    activeIndex = null;
  }

  function toggleCandidates() {
    if (disabled || candidates.length === 0) return;
    const shouldOpen = !open;
    input?.focus();
    open = shouldOpen;
    activeIndex = null;
  }

  function selectCandidate(candidate: AssignmentOption) {
    onSelect(candidate.value);
    query = "";
    open = false;
    activeIndex = null;
    input?.focus();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (disabled || candidates.length === 0) return;

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        open = true;
        if (filteredCandidates.length === 0) break;
        activeIndex =
          activeIndex === null || activeIndex === filteredCandidates.length - 1
            ? 0
            : activeIndex + 1;
        break;
      case "ArrowUp":
        event.preventDefault();
        open = true;
        if (filteredCandidates.length === 0) break;
        activeIndex =
          activeIndex === null || activeIndex === 0
            ? filteredCandidates.length - 1
            : activeIndex - 1;
        break;
      case "Enter":
        if (open && activeIndex !== null && filteredCandidates[activeIndex]) {
          event.preventDefault();
          selectCandidate(filteredCandidates[activeIndex]);
        }
        break;
      case "Escape":
        if (open) {
          event.preventDefault();
          open = false;
          activeIndex = null;
        }
        break;
    }
  }

  $effect(() => {
    if (open && activeIndex !== null)
      root
        ?.querySelector("#" + id + "-option-" + activeIndex)
        ?.scrollIntoView({ block: "nearest" });
  });

  function closeOnOutsideClick(event: MouseEvent) {
    if (open && root && !root.contains(event.target as Node)) {
      open = false;
      activeIndex = null;
    }
  }
</script>

<svelte:body onclick={closeOnOutsideClick} />

<div class="relative flex-none" bind:this={root}>
  <label class="fr-label fr-sr-only" for={id}>{copy.label}</label>
  <div class="relative">
    <input
      bind:this={input}
      bind:value={query}
      {id}
      type="text"
      role="combobox"
      class="fr-input pr-12"
      placeholder={candidates.length === 0 ? copy.full : copy.placeholder}
      autocomplete="off"
      aria-autocomplete="list"
      aria-controls={listboxId}
      aria-expanded={open}
      aria-activedescendant={activeIndex === null ? undefined : `${id}-option-${activeIndex}`}
      aria-describedby={describedBy}
      {disabled}
      onfocus={showCandidates}
      onclick={showCandidates}
      oninput={() => {
        open = true;
        activeIndex = null;
      }}
      onkeydown={onKeyDown}
      onblur={(event) => {
        if (!root?.contains(event.relatedTarget as Node)) {
          open = false;
          activeIndex = null;
        }
      }}
    />
    <button
      type="button"
      class={`fr-btn fr-btn--tertiary-no-outline fr-btn--sm absolute right-2 top-1/2 -translate-y-1/2 ${open ? "fr-icon-arrow-up-s-line" : "fr-icon-arrow-down-s-line"}`}
      aria-label={open ? copy.close : copy.open}
      tabindex="-1"
      {disabled}
      onmousedown={(event) => event.preventDefault()}
      onclick={toggleCandidates}
    ></button>
  </div>

  {#if open}
    <ul
      id={listboxId}
      role="listbox"
      aria-label={copy.list}
      class="absolute left-0 right-0 z-10 max-h-60 list-none overflow-y-auto border border-[color:var(--border-default-grey)] bg-[var(--background-default-grey)] shadow-[var(--overlap-shadow,0_2px_6px_rgba(0,0,0,0.16))] fr-m-0 fr-p-0"
    >
      {#each filteredCandidates as candidate, index (candidate.value)}
        <li role="none">
          <button
            id={`${id}-option-${index}`}
            type="button"
            role="option"
            tabindex="-1"
            aria-selected={index === activeIndex}
            class="flex w-full flex-col items-start border-0 bg-[var(--background-default-grey)] text-left fr-py-1w fr-px-2w hover:bg-[var(--background-contrast-grey)] [&[aria-selected=true]]:bg-[var(--background-contrast-grey)]"
            onmouseenter={() => (activeIndex = index)}
            onmousedown={(event) => event.preventDefault()}
            onclick={() => selectCandidate(candidate)}
          >
            <span>{candidate.title}</span>
            {#if candidate.detail}
              <span class="fr-text--sm fr-mb-0 text-[color:var(--text-mention-grey)]">
                {candidate.detail}
              </span>
            {/if}
          </button>
        </li>
      {:else}
        <li
          role="option"
          aria-disabled="true"
          aria-selected="false"
          class="text-[color:var(--text-mention-grey)] fr-py-1w fr-px-2w"
        >
          {copy.empty}
        </li>
      {/each}
    </ul>
  {/if}
</div>
