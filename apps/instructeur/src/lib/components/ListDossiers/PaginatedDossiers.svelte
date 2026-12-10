<script lang="ts">
  import { tick } from "svelte";
  import Pagination from "@pitchou/ui/DSFR/Pagination.svelte";
  import Select from "@pitchou/ui/Select.svelte";
  import DossiersResults from "./DossiersResults.svelte";
  import EditNextDueDateModal from "#lib/components/EditNextDueDateModal.svelte";
  import type { DossierSummary } from "@pitchou/types/API_Pitchou.ts";
  import type Dossier from "@pitchou/types/database/public/Dossier.ts";
  import type { Snippet } from "svelte";
  import { PAGE_SIZES, type SortKey } from "./query.ts";

  type Props = {
    dossiers: DossierSummary[];
    total: number;
    busy?: boolean;
    onRefresh?: () => void;
    readOnly?: boolean;
    sortKey: SortKey;
    requestedPage: number;
    pageSize: number;
    onPageSizeChange: (pageSize: number) => void;
    searchText: string;
    wholeListEmpty: boolean;
    followedIds: Set<Dossier["id"]>;
    notificationViewed: (id: Dossier["id"]) => boolean;
    notificationUpdatedAt: (id: Dossier["id"]) => Date | string | null;
    follow: (id: Dossier["id"]) => Promise<void>;
    leave: (id: Dossier["id"]) => Promise<void>;
    navigatePage: (page: number) => void;
    emptyListMessage?: Snippet<[{ wholeListEmpty: boolean }]>;
  };
  let {
    dossiers,
    total,
    busy = false,
    onRefresh,
    readOnly = false,
    sortKey,
    requestedPage,
    pageSize,
    onPageSizeChange,
    searchText,
    wholeListEmpty,
    followedIds,
    notificationViewed,
    notificationUpdatedAt,
    follow,
    leave,
    navigatePage,
    emptyListMessage,
  }: Props = $props();
  const pageCount = $derived(Math.max(1, Math.ceil(total / pageSize)));
  const currentPage = $derived(Math.min(Math.max(1, requestedPage), pageCount));
  let results: HTMLDivElement | undefined = $state();
  // A save can move the card to another month or page before the server responds.
  let editingDueDate: Pick<DossierSummary, "id" | "name"> | undefined = $state();
  let dueDateSaved = false;

  // The refresh rebuilds the cards, so focus moves back once the new page arrives.
  let focusAfterRefresh: { id: DossierSummary["id"]; before: DossierSummary[] } | undefined;

  export function focusResults() {
    results?.focus();
  }

  // A follow change resolves once the list shows it, which may have removed the focused card.
  // Safari and Firefox on macOS do not focus a clicked button, so only a control that held
  // the focus and left the page moves it.
  const keepingFocus =
    (change: (id: Dossier["id"]) => Promise<void>) => async (id: Dossier["id"]) => {
      const trigger = document.activeElement;
      await change(id);
      await tick();
      const triggerLeft =
        trigger instanceof HTMLElement && trigger !== document.body && !trigger.isConnected;
      if (triggerLeft && document.activeElement === document.body) focusResults();
    };

  function focusActionsTrigger(id: DossierSummary["id"] | undefined) {
    const trigger = document.querySelector<HTMLButtonElement>(
      `button[aria-controls="dossier-actions-menu-${id}"]`,
    );
    (trigger ?? results)?.focus();
  }

  async function closeDueDateEditor() {
    const id = editingDueDate?.id;
    editingDueDate = undefined;
    // Closing without saving changed nothing to reload.
    if (dueDateSaved && id !== undefined && onRefresh) {
      focusAfterRefresh = { id, before: dossiers };
      onRefresh();
    }
    dueDateSaved = false;
    await tick();
    focusActionsTrigger(id);
  }

  $effect(() => {
    if (busy || !focusAfterRefresh || dossiers === focusAfterRefresh.before) return;
    const { id } = focusAfterRefresh;
    focusAfterRefresh = undefined;
    void tick().then(() => {
      // Leave focus alone if the user moved it while the page was loading.
      const active = document.activeElement;
      if (active === document.body || active === results) focusActionsTrigger(id);
    });
  });
  // Focus moves to the results once the chosen page arrived, so they are read, not the old ones.
  let focusAfterPage:
    | { before: DossierSummary[]; trigger: Element | null; loading: boolean }
    | undefined;
  $effect(() => {
    const shown = dossiers;
    if (busy) {
      if (focusAfterPage) focusAfterPage.loading = true;
      return;
    }
    if (!focusAfterPage?.loading) return;
    const { before, trigger } = focusAfterPage;
    focusAfterPage = undefined;
    // A failed page keeps the focus where it was; so does a user who moved it meanwhile.
    if (shown === before) return;
    void tick().then(() => {
      const active = document.activeElement;
      if (active === trigger || active === document.body) results?.focus();
    });
  });

  const selectors = $derived.by<undefined | [undefined, ...(() => void)[]]>(() => {
    if (total <= pageSize) return;
    return [
      undefined,
      ...Array.from({ length: pageCount }, (_, i) => () => {
        if (i + 1 === currentPage) return;
        // A page chosen while a list loads already waits for that load to end.
        focusAfterPage = { before: dossiers, trigger: document.activeElement, loading: busy };
        navigatePage(i + 1);
      }),
    ];
  });
</script>

<div class="flex flex-wrap items-center justify-end gap-3">
  <div class="flex items-center gap-2">
    <label class="fr-m-0" for="dossiers-page-size">Dossiers par page</label>
    <Select
      id="dossiers-page-size"
      class="w-24 shrink-0"
      options={PAGE_SIZES.map((size) => ({ value: String(size), label: String(size) }))}
      value={String(pageSize)}
      onChange={(value) => onPageSizeChange(Number(value))}
    />
  </div>
</div>
<div
  bind:this={results}
  role="region"
  aria-busy={busy}
  aria-label={searchText.trim()
    ? `Résultats de recherche pour «${searchText}»`
    : "Liste des dossiers"}
  tabindex="-1"
  class="focus:[outline:2px_solid_var(--bf500)] focus:[outline-offset:2px]"
>
  <DossiersResults
    {onRefresh}
    onEditDueDate={(dossier) => (editingDueDate = dossier)}
    {readOnly}
    {dossiers}
    {sortKey}
    {wholeListEmpty}
    {followedIds}
    {notificationViewed}
    {notificationUpdatedAt}
    follow={keepingFocus(follow)}
    leave={keepingFocus(leave)}
    {emptyListMessage}
  />
</div>
{#if selectors}<Pagination pageSelectors={selectors} currentPage={selectors[currentPage]} />{/if}

{#if editingDueDate}
  <EditNextDueDateModal
    dossierId={editingDueDate.id}
    dossierName={editingDueDate.name}
    onSaved={() => (dueDateSaved = true)}
    onClose={closeDueDateEditor}
  />
{/if}
