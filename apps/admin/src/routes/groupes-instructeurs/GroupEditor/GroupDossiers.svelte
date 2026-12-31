<script lang="ts">
  import { onMount, tick } from "svelte";
  import { dossierListRevision } from "#lib/dossierChanges.ts";
  import Pagination from "#lib/components/Pagination.svelte";
  import { GROUP_DOSSIERS_PAGE_SIZE, type GroupDossiersPage } from "@pitchou/types/groupRouting.ts";

  let { groupId, dossierCount = $bindable() }: { groupId: string; dossierCount: number } = $props();
  let result = $state<GroupDossiersPage>();
  let loadingPage = $state<number | undefined>(1);
  const titleWidths = ["w-3/4 sm:w-1/3", "w-5/6 sm:w-1/2", "w-2/3 sm:w-2/5"];
  const listClass =
    "m-0 list-none divide-y divide-[var(--border-default-grey)] rounded-xl border border-[var(--border-default-grey)] p-0";
  const rowClass =
    "flex flex-col items-start justify-between gap-2 px-4 py-3 text-sm sm:flex-row sm:items-center";
  let failedPage = $state<number>();
  let range = $state<HTMLParagraphElement>();
  let controller: AbortController | undefined;

  onMount(() => {
    const unsubscribe = dossierListRevision.subscribe(() => {
      void loadPage(loadingPage ?? failedPage ?? result?.page ?? 1, false);
    });
    return () => {
      unsubscribe();
      controller?.abort();
    };
  });

  async function loadPage(page: number, moveFocus = true) {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    loadingPage = page;
    failedPage = undefined;
    try {
      const response = await fetch(`/api/groupes-instructeurs/${groupId}/dossiers?page=${page}`, {
        signal,
      });
      if (!response.ok) throw new Error();
      const data: GroupDossiersPage = await response.json();
      if (signal.aborted) return;
      result = data;
      dossierCount = data.total;
      loadingPage = undefined;
      if (moveFocus) {
        await tick();
        range?.focus({ preventScroll: true });
        range?.scrollIntoView({ block: "nearest" });
      }
    } catch {
      if (signal.aborted) return;
      failedPage = page;
      loadingPage = undefined;
    }
  }
</script>

{#if loadingPage}
  {@const pageSize = result?.pageSize ?? GROUP_DOSSIERS_PAGE_SIZE}
  {@const remaining = dossierCount - (loadingPage - 1) * pageSize}
  <p class="sr-only" role="status">Chargement des dossiers…</p>
  <div class="motion-safe:animate-pulse" aria-hidden="true">
    <div class="mb-3 flex h-5 items-center">
      <div class="h-3 w-36 rounded bg-[var(--background-contrast-grey)]"></div>
    </div>
    {#if remaining > 0}
      <ul class={listClass}>
        {#each Array(Math.min(pageSize, remaining)) as _, i}
          <li class={rowClass}>
            <div
              class="my-1 h-3 rounded bg-[var(--background-contrast-grey)] {titleWidths[
                i % titleWidths.length
              ]}"
            ></div>
            <div class="h-6 w-24 rounded-full bg-[var(--background-contrast-grey)]"></div>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{:else if result?.total}
  {@const start = (result.page - 1) * result.pageSize}
  <p class="hint mb-3 scroll-mt-48" tabindex="-1" bind:this={range}>
    Dossiers {(start + 1).toLocaleString("fr-FR")} à {(
      start + result.dossiers.length
    ).toLocaleString("fr-FR")} sur {result.total.toLocaleString("fr-FR")}
  </p>
  <ul class={listClass}>
    {#each result.dossiers as dossier (dossier.id)}
      <li class={rowClass}>
        <a
          class="inline-flex min-w-0 items-center bg-none after:shrink-0"
          href={`/dossiers/${dossier.id}`}
          target="_blank"
          rel="noreferrer"
        >
          <span class="wrap-anywhere underline underline-offset-4"
            >{dossier.name || "Dossier sans nom"}&nbsp;·&nbsp;#{dossier.id}</span
          ><span class="sr-only">, nouvel onglet</span>
        </a>
        <span
          class="shrink-0 rounded-full bg-[var(--background-contrast-blue-france)] px-2.5 py-1 text-xs font-semibold text-[var(--text-action-high-blue-france)]"
        >
          {dossier.accessLevel === "instruct" ? "Instruction" : "Lecture complète"}
        </span>
      </li>
    {/each}
  </ul>
{:else if !failedPage}
  <p class="empty scroll-mt-48" tabindex="-1" bind:this={range}>
    Aucun dossier n’est affecté à ce groupe.
  </p>
{/if}
{#if result && result.pageCount > 1}
  <fieldset class="mt-4 min-w-0 border-0 p-0 [&_nav]:flex-wrap" disabled={!!loadingPage}>
    <legend class="sr-only">Pages des dossiers du groupe</legend>
    <Pagination
      current={result.page}
      total={result.pageCount}
      label="Pagination des dossiers"
      onChange={loadPage}
    />
  </fieldset>
{/if}
{#if failedPage}
  {@const retryPage = failedPage}
  <p role="alert" class="fr-error-text">Impossible de charger les dossiers du groupe.</p>
  <button
    type="button"
    class="fr-btn fr-btn--secondary fr-btn--sm"
    onclick={() => loadPage(retryPage)}>Réessayer</button
  >
{/if}
