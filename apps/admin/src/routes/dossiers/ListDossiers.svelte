<script lang="ts">
  import { can } from "#lib/access.svelte.ts";
  import { onMount } from "svelte";
  import { dossierListRevision } from "#lib/dossierChanges.ts";

  import Pagination from "#lib/components/ListPagination.svelte";

  import {
    loadDossiers,
    defaultDossiersQuery,
    AccessDeniedError,
    type DossiersQuery,
    type AdminDossierSummary,
  } from "#lib/actions/adminDossiers.ts";
  import type {
    DossiersFilters,
    DossierSortKey,
    DossierSortOrder,
  } from "#lib/actions/adminDossierTypes.ts";
  import { pageHeader } from "#lib/pageHeader.svelte.ts";
  import DossierCards from "./DossierCards.svelte";
  import CreateDossierModal from "./CreateDossierModal.svelte";
  import DossiersListControls from "./DossiersListControls.svelte";

  let query = $state<DossiersQuery>(defaultDossiersQuery());
  let dossiers = $state<AdminDossierSummary[]>([]);
  let total = $state(0);
  let loading = $state(false);
  let loadError = $state<string | null>(null);
  let accessDenied = $state(false);
  let creatingDossier = $state(false);

  // The "create" entry point lives in the shell header ("+").
  $effect(() => {
    if (!can("admin:dossiers:create")) return;
    pageHeader.setAction({ label: "Créer un dossier", onClick: () => (creatingDossier = true) });
    return () => pageHeader.clearAction();
  });

  // Monotonic request id: only the latest in-flight response is allowed to win,
  // so a slow earlier request can never overwrite a newer one.
  let requestId = 0;

  const pageCount = $derived(Math.max(1, Math.ceil(total / query.pageSize)));
  const paginated = $derived(pageCount > 1);

  type PageSelector = () => void;
  const pageSelectors = $derived.by<undefined | [undefined, ...PageSelector[]]>(() => {
    if (!paginated) return;
    const selectors = Array.from({ length: pageCount }, (_v, i) => () => goToPage(i + 1));
    return [undefined, ...selectors];
  });
  const currentPageSelector = $derived(pageSelectors ? pageSelectors[query.page] : undefined);

  async function reload(): Promise<void> {
    const id = ++requestId;
    loading = true;
    loadError = null;
    try {
      const page = await loadDossiers(query);
      // A newer request superseded this one.
      if (id !== requestId) return;
      // Reassigning dossiers can remove the last page of filtered results.
      const lastPage = Math.max(1, Math.ceil(page.total / query.pageSize));
      if (query.page > lastPage) {
        query.page = lastPage;
        if (page.total) return reload();
      }
      dossiers = page.dossiers;
      total = page.total;
    } catch (e) {
      if (id !== requestId) return;
      if (e instanceof AccessDeniedError) {
        accessDenied = true;
      } else {
        loadError = e instanceof Error ? e.message : String(e);
      }
      dossiers = [];
      total = 0;
    } finally {
      if (id === requestId) loading = false;
    }
  }

  function goToPage(page: number) {
    query.page = page;
    reload();
  }

  // Debounce the free-text search so we fire one request when typing settles,
  // not one per keystroke.
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  function onSearchInput(value: string) {
    query.search = value;
    query.page = 1;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(reload, 300);
  }

  function onFilterChange(updates: Partial<DossiersFilters>) {
    Object.assign(query, updates);
    query.page = 1;
    reload();
  }

  function onSortChange(sort: DossierSortKey, order: DossierSortOrder) {
    query.sort = sort;
    query.order = order;
    query.page = 1;
    reload();
  }

  onMount(() => dossierListRevision.subscribe(reload));
</script>

{#if accessDenied}
  <div class="fr-alert fr-alert--error fr-mb-3w" role="alert">
    <h3 class="fr-alert__title">Accès réservé aux administrateurs</h3>
    <p>Cette page est réservée aux administrateurs Pitchou.</p>
  </div>
{:else}
  <DossiersListControls
    {query}
    {total}
    {loading}
    onSearch={onSearchInput}
    onFilter={onFilterChange}
    onSort={onSortChange}
  />

  {#if loadError}
    <div class="fr-alert fr-alert--error fr-alert--sm fr-my-2w" role="alert">
      <p>{loadError}</p>
    </div>
  {/if}

  {#if dossiers.length >= 1}
    <DossierCards rows={dossiers} />

    {#if pageSelectors}
      <div class="mt-2">
        <Pagination {pageSelectors} currentPage={currentPageSelector} />
      </div>
    {/if}
  {:else if !loading}
    <p class="fr-mt-2w">Aucun dossier ne correspond à cette recherche.</p>
  {/if}
{/if}

{#if creatingDossier}
  <CreateDossierModal onClose={() => (creatingDossier = false)} />
{/if}
