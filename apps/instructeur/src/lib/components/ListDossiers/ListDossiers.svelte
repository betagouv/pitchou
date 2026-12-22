<script lang="ts">
  import type { ListDossiersProps } from "./props.ts";
  import {
    WITHOUT_INSTRUCTEUR,
    buildDossiersSearchParams,
    clearFilters,
    copyDossiersQuery,
    countActiveFilters,
    toggleQuickFilter,
  } from "./listModel.ts";
  import { createListControls } from "./controls.svelte.ts";
  import PaginatedDossiers from "./PaginatedDossiers.svelte";
  import DossiersToolbar from "./DossiersToolbar.svelte";
  import DossiersFilterModal from "./DossiersFilterModal.svelte";
  import DossiersLoadState from "./DossiersLoadState.svelte";
  import DossiersLoadErrorActions from "./DossiersLoadErrorActions.svelte";
  import { tick } from "svelte";
  let props: ListDossiersProps = $props();
  let {
    title,
    server,
    loading = false,
    loadError,
    onRetry,
    email = "",
    followRelations,
    followedOnly = false,
    recentSearches = [],
    showFilterInstructeurice = false,
    showFilterEnjeu = true,
    showFilterActionInstructeur = false,
    showFilterUnread = false,
    notificationByDossier,
    emptyListMessage,
  }: ListDossiersProps = $derived(props);

  const controls = createListControls(() => props);
  // Until a first list arrives, search, filters and sort have nothing to act on.
  const unavailable = $derived(loading || (!!loadError && !server.result));

  let paginated: ReturnType<typeof PaginatedDossiers> | undefined = $state();
  let focusAfterRetry = false;
  function retry() {
    focusAfterRetry = true;
    onRetry?.();
  }
  // The list's address carries filters the server rejects; the reset replaces that entry.
  function resetFilters() {
    focusAfterRetry = true;
    void controls.navigate(clearFilters(controls.query), true);
  }
  $effect(() => {
    if (server.busy || !focusAfterRetry) return;
    focusAfterRetry = false;
    // A failed retry keeps its button focused; a successful one removes it with its alert.
    void tick().then(() => {
      if (document.activeElement === document.body) paginated?.focusResults();
    });
  });
</script>

<div class="flex flex-col fr-mt-2w">
  <DossiersToolbar
    {title}
    {loading}
    controlsDisabled={unavailable}
    {loadError}
    searchText={controls.query.text}
    recentSearches={unavailable ? [] : recentSearches}
    {showFilterInstructeurice}
    {showFilterEnjeu}
    {showFilterActionInstructeur}
    {showFilterUnread}
    withoutInstructeurActive={controls.query.instructeur.includes(WITHOUT_INSTRUCTEUR)}
    enjeuActive={controls.query.enjeu}
    actionInstructeurActive={controls.query.actionInstructeur}
    unreadActive={controls.query.nouveaute === "oui"}
    activeFilterCount={countActiveFilters(controls.query)}
    numberFiltered={controls.numberFiltered}
    busy={server.busy}
    searchDebounce={300}
    localisation={controls.query.localisation}
    {followedOnly}
    exportQuery={buildDossiersSearchParams(controls.query).toString()}
    exportCount={server.result?.total}
    chips={controls.chips}
    sortKey={controls.query.sort}
    sortOrder={controls.query.order}
    onSearch={(text) =>
      controls.applySearch({ ...copyDossiersQuery(controls.query), text, page: 1 }, true)}
    onToggleWithoutInstructeur={() =>
      controls.applySearch(toggleQuickFilter(controls.query, "withoutInstructeur"))}
    onToggleEnjeu={() => controls.applySearch(toggleQuickFilter(controls.query, "enjeu"))}
    onToggleActionInstructeur={() =>
      controls.applySearch(toggleQuickFilter(controls.query, "actionInstructeur"))}
    onToggleUnread={() => controls.applySearch(toggleQuickFilter(controls.query, "nouveaute"))}
    onOpenFilters={controls.openFilters}
    onRemoveFilter={controls.applySearch}
    onSort={controls.onSort}
  />

  <div aria-live="polite" aria-atomic="true" class="fr-sr-only">
    {#if controls.statusMessage}{controls.statusMessage}{/if}
  </div>
</div>

{#if controls.modalOpen}
  <DossiersFilterModal
    showLocalisationScope={!followedOnly}
    open={controls.modalOpen}
    bind:draft={controls.draft}
    {showFilterInstructeurice}
    options={server.options}
    numberResults={controls.numberFiltered}
    resultsPending={controls.resultsPending}
    resultsUnavailable={!!loadError}
    onApply={controls.applyFilters}
    onClose={controls.closeFilters}
  />
{/if}

{#if unavailable}
  <DossiersLoadState
    {loading}
    {loadError}
    onRetry={onRetry && retry}
    onResetFilters={resetFilters}
  />
{:else}
  {#if loadError}
    <div class="fr-alert fr-alert--error fr-alert--sm fr-my-2w" role="alert">
      {#key loadError}<p>{loadError.message} Les résultats précédents restent affichés.</p>{/key}
      <DossiersLoadErrorActions
        {loadError}
        busy={server.busy}
        small
        onRetry={retry}
        onResetFilters={resetFilters}
      />
    </div>
  {/if}
  <PaginatedDossiers
    bind:this={paginated}
    readOnly={controls.query.localisation === "france"}
    dossiers={server.result?.items ?? []}
    total={server.result?.total ?? 0}
    busy={server.busy}
    onRefresh={server.refresh}
    sortKey={controls.query.sort}
    requestedPage={server.result?.page ?? controls.query.page}
    pageSize={controls.query.pageSize}
    onPageSizeChange={(pageSize) =>
      controls.navigate({ ...copyDossiersQuery(controls.query), pageSize, page: 1 }, true)}
    searchText={controls.query.text}
    wholeListEmpty={server.result?.scopeTotal === 0}
    followedIds={followRelations?.get(email) ?? new Set()}
    notificationViewed={(id) => notificationByDossier.get(id)?.viewed ?? true}
    notificationUpdatedAt={(id) => notificationByDossier.get(id)?.updated_at ?? null}
    follow={server.follow}
    leave={server.leave}
    navigatePage={(page) => controls.navigate({ ...copyDossiersQuery(controls.query), page })}
    {emptyListMessage}
  />
{/if}
