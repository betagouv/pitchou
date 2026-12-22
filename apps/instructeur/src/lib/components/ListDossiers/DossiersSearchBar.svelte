<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  type Props = {
    searchText: string;
    debounceMs?: number;
    navigationKey?: string;
    /** Recent searches offered as clickable suggestions, most recent first */
    suggestions: string[];
    /** May return a promise that settles once the search was shown */
    onSearch: (text: string) => unknown;
  };

  let { searchText, suggestions, onSearch, debounceMs = 0, navigationKey }: Props = $props();

  let text = $state(untrack(() => searchText));
  /** The text last sent, until its navigation arrives or ends */
  let sent: string | undefined;
  let timer: ReturnType<typeof setTimeout>;
  $effect(() => {
    const next = searchText;
    void navigationKey;
    untrack(() => {
      // The arrival of the text sent, which the URL trims, keeps what was typed since, and its
      // pending search.
      const arrived = sent !== undefined && next === sent.trim();
      sent = undefined;
      if (arrived) return;
      // Any other navigation cancels the pending search, so the field shows the URL's text,
      // keeping only spaces typed around it.
      clearTimeout(timer);
      if (text.trim() !== next) text = next;
    });
  });
  onDestroy(() => clearTimeout(timer));

  function send(value: string) {
    sent = value;
    void Promise.resolve(onSearch(value)).finally(() => {
      if (sent === value) sent = undefined;
    });
  }
  function search(value: string, immediate = false) {
    clearTimeout(timer);
    if (!debounceMs || immediate) send(value);
    else timer = setTimeout(() => send(value), debounceMs);
  }

  let suggestionsOpen = $state(false);
  let searchRoot: HTMLElement | undefined = $state();

  const currentTerm = $derived(text.trim().toLowerCase());
  const visibleSuggestions = $derived(
    suggestions.filter((suggestion) => suggestion.toLowerCase() !== currentTerm),
  );

  function onBodyClick(event: MouseEvent) {
    if (suggestionsOpen && searchRoot && !searchRoot.contains(event.target as Node)) {
      suggestionsOpen = false;
    }
  }

  function selectSuggestion(suggestion: string) {
    suggestionsOpen = false;
    text = suggestion;
    search(suggestion, true);
  }
</script>

<svelte:body onclick={onBodyClick} />

<div
  class="relative min-w-0 basis-full lg:min-w-[12rem] lg:flex-[1_1_12rem]"
  bind:this={searchRoot}
>
  <form
    class="fr-search-bar fr-search-bar--sm"
    role="search"
    onsubmit={(e) => {
      e.preventDefault();
      suggestionsOpen = false;
      const data = new FormData(e.currentTarget);
      search(String(data.get("texte-de-recherche") ?? ""), true);
    }}
  >
    <label class="fr-label" for="recherche-dossier">Rechercher un dossier</label>
    <input
      bind:value={text}
      class="fr-input"
      id="recherche-dossier"
      name="texte-de-recherche"
      placeholder="Rechercher"
      type="search"
      autocomplete="off"
      onfocus={() => (suggestionsOpen = true)}
      oninput={(e) => search(e.currentTarget.value)}
    />
    <button title="Rechercher un dossier" type="submit" class="fr-btn">Rechercher un dossier</button
    >
  </form>

  {#if suggestionsOpen && visibleSuggestions.length > 0}
    <ul
      class="absolute z-30 top-[calc(100%+0.25rem)] left-0 right-0 fr-m-0 fr-py-1v fr-px-0 list-none bg-[var(--background-default-grey)] border border-[color:var(--border-default-grey)] rounded-[0.25rem] shadow-[var(--overlap-shadow,0_2px_6px_rgba(0,0,0,0.16))]"
      role="listbox"
      aria-label="Recherches récentes"
    >
      <li
        class="fr-pt-1w fr-px-2w fr-pb-1v text-[color:var(--text-mention-grey)] text-[0.75rem] uppercase"
        role="presentation"
      >
        Recherches récentes
      </li>
      {#each visibleSuggestions as suggestion (suggestion)}
        <li role="none">
          <button
            type="button"
            role="option"
            aria-selected="false"
            class="block w-full text-left fr-py-1w fr-px-2w bg-none border-0 cursor-pointer hover:bg-[var(--background-contrast-grey)] fr-icon-time-line fr-btn--icon-left"
            onclick={() => selectSuggestion(suggestion)}
          >
            {suggestion}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>
