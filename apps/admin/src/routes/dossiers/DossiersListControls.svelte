<script lang="ts">
  import ListToolbar from "#lib/components/ListToolbar.svelte";
  import { groupRevision } from "#lib/groupRevision.ts";
  import { loadGroupesInstructeurs } from "#lib/actions/adminDossiers.ts";
  import type {
    AdminGroupeInstructeurs,
    DossiersFilters,
    DossiersQuery,
    DossierSortKey,
    DossierSortOrder,
  } from "#lib/actions/adminDossierTypes.ts";
  import DossiersFilterPanel from "./DossiersFilterPanel.svelte";
  import DossiersSortPanel from "./DossiersSortPanel.svelte";

  let {
    query,
    total,
    loading,
    onSearch,
    onFilter,
    onSort,
  }: {
    query: DossiersQuery;
    total: number;
    loading: boolean;
    onSearch: (value: string) => void;
    onFilter: (updates: Partial<DossiersFilters>) => void;
    onSort: (sort: DossierSortKey, order: DossierSortOrder) => void;
  } = $props();

  let filterPanelOpen = $state(false);
  let sortPanelOpen = $state(false);

  const activeFilterCount = $derived(
    [query.phase, query.source, query.primaryDepartment, query.groupe].filter(Boolean).length,
  );

  let groupes = $state<AdminGroupeInstructeurs[] | null>(null);
  let groupesError = $state<string | null>(null);
  let requestedFor: number | undefined;

  // Groupes are only needed once the filter panel is opened.
  $effect(() => {
    if (!filterPanelOpen || requestedFor === $groupRevision) return;
    const revision = $groupRevision;
    requestedFor = revision;
    groupes = null;
    groupesError = null;
    loadGroupesInstructeurs()
      .then((loaded) => {
        if (requestedFor === revision) groupes = loaded;
      })
      .catch((e: unknown) => {
        if (requestedFor !== revision) return;
        requestedFor = undefined;
        groupesError = e instanceof Error ? e.message : String(e);
      });
  });
</script>

<div class="admin-list-controls">
  <div class="flex flex-col gap-2">
    <ListToolbar
      id="recherche-dossier"
      label="Rechercher un dossier"
      placeholder="Nom, porteur de projet ou numéro DN"
      value={query.search}
      {onSearch}
      bind:filterOpen={filterPanelOpen}
      bind:sortOpen={sortPanelOpen}
      filterCount={activeFilterCount}
    />
    {#if filterPanelOpen}<DossiersFilterPanel
        filters={query}
        {groupes}
        {groupesError}
        onChange={onFilter}
      />{/if}
    {#if sortPanelOpen}<DossiersSortPanel
        selectedSort={query.sort}
        sortOrder={query.order}
        onChange={onSort}
      />{/if}
    <p class="list-status" aria-live="polite">
      <span class="font-semibold">{total}</span><span class="text-sm"
        >&nbsp;dossier{total > 1 ? "s" : ""}</span
      >
      {#if loading}
        <span class="fr-text--sm fr-text-mention--grey fr-ml-1w">— chargement…</span>
      {/if}
    </p>
  </div>
</div>
