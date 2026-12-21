<script lang="ts">
  import PageHelp from "#lib/components/PageHelp.svelte";
  import { tick } from "svelte";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";

  import type { NiveauAARRI, UtilisateurAARRI } from "@pitchou/types/API_Pitchou.ts";
  import Pagination from "#lib/components/ListPagination.svelte";

  import {
    parseUtilisateursQuery,
    filterUtilisateurs,
    compareUtilisateurs,
    utilisateursToCSV,
    listeGroupesInstructeurs,
    type SortKey,
    type SortOrder,
  } from "./utilisateursList.ts";
  import { downloadEvenementsCSV } from "#lib/actions/admin.ts";
  import { pageHeader } from "#lib/pageHeader.svelte.ts";
  import UtilisateursListControls from "./UtilisateursListControls.svelte";
  import UtilisateurCards from "./UtilisateurCards.svelte";
  import RepartitionNiveaux from "./RepartitionNiveaux.svelte";
  import LevelsAARRIDetails from "./LevelsAARRIDetails.svelte";

  type Props = {
    utilisateurs: UtilisateurAARRI[];
  };

  let { utilisateurs }: Props = $props();
  const canReadEvents = $derived(page.data.user?.permissions.includes("admin:events:read"));

  const UTILISATEURS_PER_PAGE = 20;

  // The URL query string is the single source of truth for search, filter, sort and page.
  const query = $derived(
    parseUtilisateursQuery(new URLSearchParams(page.url.searchParams.toString())),
  );

  let downloadError: string | null = $state(null);
  let pageTitleElement: HTMLHeadingElement | undefined = $state();

  const groupesInstructeurs = $derived(listeGroupesInstructeurs(utilisateurs));

  const filteredUtilisateurs = $derived(filterUtilisateurs(utilisateurs, query));

  const pageCount = $derived(
    Math.max(1, Math.ceil(filteredUtilisateurs.length / UTILISATEURS_PER_PAGE)),
  );
  // Clamp in case the URL points past the last page (e.g. after narrowing the filter)
  const currentPage = $derived(Math.min(query.page, pageCount));

  const paginated = $derived(filteredUtilisateurs.length > UTILISATEURS_PER_PAGE);

  const displayedUtilisateurs = $derived.by(() => {
    const sorted = [...filteredUtilisateurs].sort((a, b) =>
      compareUtilisateurs(a, b, query.sort, query.order),
    );
    if (!paginated) return sorted;
    return sorted.slice(
      UTILISATEURS_PER_PAGE * (currentPage - 1),
      UTILISATEURS_PER_PAGE * currentPage,
    );
  });

  type PageSelector = () => void;
  const pageSelectors = $derived.by<undefined | [undefined, ...PageSelector[]]>(() => {
    if (!paginated) return;
    const selectors = Array.from({ length: pageCount }, (_v, i) => () => goToPage(i + 1));
    return [undefined, ...selectors];
  });

  const pageText = $derived(
    query.searchText.trim()
      ? `Résultats de recherche pour «${query.searchText}» : Page ${currentPage} sur ${pageCount}`
      : `Page ${currentPage} sur ${pageCount}`,
  );

  // Write the given param updates to the URL. A `null` or empty value removes the param.
  // Any change other than pagination drops the page, sending the user back to the first one.
  function updateQuery(updates: Record<string, string | null>, { resetPage = true } = {}) {
    const params = new URLSearchParams(page.url.searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === "") {
        params.delete(key);
      } else {
        params.set(key, value);
      }
    }
    if (resetPage) {
      params.delete("page");
    }

    const search = params.toString();
    goto(search ? `?${search}` : page.url.pathname, {
      replace: true,
      reset: false,
    });
  }

  function goToPage(n: number) {
    updateQuery({ page: n > 1 ? String(n) : null }, { resetPage: false });
    tick().then(() => pageTitleElement?.focus());
  }

  function onFilterChange(updates: { niveau?: NiveauAARRI | ""; groupe?: string }) {
    updateQuery(updates);
  }

  function onSortChange(sort: SortKey, order: SortOrder) {
    updateQuery({
      tri: sort === "niveau" ? null : sort,
      ordre: order === "desc" ? null : "asc",
    });
  }

  $effect(() => {
    const downloads = [
      { label: "Liste des utilisateurs (CSV)", onClick: downloadListeUtilisateurs },
    ];
    if (canReadEvents) {
      downloads.push({
        label: "Évènements (CSV)",
        onClick: () => {
          downloadError = null;
          void downloadEvenementsCSV().catch((error: Error) => (downloadError = error.message));
        },
      });
    }
    pageHeader.setDownloads(downloads);
    return () => pageHeader.clearDownloads();
  });

  function downloadListeUtilisateurs() {
    downloadError = null;
    const csv = utilisateursToCSV(utilisateurs);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const today = new Date().toISOString().slice(0, 10);
    const a = document.createElement("a");
    a.href = url;
    a.download = `instructrices_aarri_${today}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
</script>

<div class="flex flex-col gap-2">
  <PageHelp title="Niveaux AARRI">
    <LevelsAARRIDetails />
    <h3>Téléchargements</h3>
    <p>
      Le bouton de téléchargement dans l’en-tête permet d’exporter la liste complète des
      utilisateurs suivis et leurs niveaux au format CSV.
      {#if canReadEvents}
        Vous pouvez aussi télécharger les évènements enregistrés, y compris les termes de recherche.
      {/if}
      Les filtres de cette page ne limitent pas les téléchargements.
    </p>
  </PageHelp>

  {#if downloadError}
    <div class="fr-alert fr-alert--error fr-mb-2w" role="alert">
      <p>{downloadError}</p>
    </div>
  {/if}

  <RepartitionNiveaux {utilisateurs} />

  <UtilisateursListControls
    {query}
    groupes={groupesInstructeurs}
    onSearch={(value) => updateQuery({ q: value })}
    onFilter={onFilterChange}
    onSort={onSortChange}
  />

  <div class="flex flex-row justify-between items-baseline gap-2">
    <p class="list-status" data-testid="compteur-utilisateurs" aria-live="polite">
      <span class="font-semibold">{filteredUtilisateurs.length}</span><span class="text-sm"
        >/{utilisateurs.length} utilisateurices</span
      >
    </p>
    <h2
      bind:this={pageTitleElement}
      tabindex="-1"
      class="text-[1rem] font-normal fr-mb-0 focus:[outline:2px_solid_var(--bf500)] focus:[outline-offset:2px]"
    >
      {pageText}
    </h2>
  </div>
</div>

<UtilisateurCards utilisateurs={displayedUtilisateurs} />

{#if pageSelectors}
  <div class="mt-2">
    <Pagination {pageSelectors} currentPage={pageSelectors[currentPage]} />
  </div>
{/if}
