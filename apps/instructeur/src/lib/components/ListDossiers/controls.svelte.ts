import { buildActiveFilterChips } from "./filterChips.ts";
import type { ListDossiersProps } from "./props.ts";
import type { DossiersQuery, SortKey, SortOrder } from "./listModel.ts";
import {
  buildDossiersSearchParams,
  buildSearchEvent,
  copyDossiersQuery,
  readDossiersQuery,
  serviceLabel,
} from "./listModel.ts";
import { sendDossierSearchEvent } from "#lib/shared/aarri.ts";
import { navigating, page } from "$app/state";
import { goto } from "$app/navigation";
import { untrack, onDestroy } from "svelte";
import { rememberDossiersQuery } from "./persistence.svelte.ts";
import { especeLabelByCD_REF } from "./filterOptions.ts";
import { loadFilterSpecies } from "./species.svelte.ts";
import { store } from "#lib/state/store.svelte.ts";

class DossiersControls {
  private getProps!: () => ListDossiersProps;
  private props = $derived(this.getProps());
  query = $derived.by(() => {
    const query = readDossiersQuery(new URLSearchParams(page.url.searchParams.toString()));
    if (this.props.followedOnly) query.localisation = "assigned";
    return query;
  });
  draft = $state<DossiersQuery>(readDossiersQuery(new URLSearchParams()));
  modalOpen = $state(false);
  statusMessage = $state("");
  private filterParamsAtOpening = "";
  /** Search params this drawer session navigated to, so their late landing keeps it open */
  private drawerTargets = new Set<string>();
  /** Whether this drawer session added its history entry, which its later changes replace */
  private drawerEntryAdded = false;
  private searchVersion = 0;
  private statusTimer: ReturnType<typeof setTimeout> | undefined;
  private pendingSearch = $state<DossiersQuery>();
  numberFiltered = $derived(this.props.server.result?.total ?? 0);
  /** The drawer's count lags behind its draft until the list it reflects has loaded */
  resultsPending = $derived(
    this.props.server.busy ||
      (this.modalOpen &&
        buildDossiersSearchParams(this.filterTarget()).toString() !==
          buildDossiersSearchParams(this.query).toString()),
  );
  private activiteLabels = $derived(
    new Map(this.props.server.options?.activites.map(({ code, label }) => [code, label])),
  );
  private especeLabels = $derived(especeLabelByCD_REF(store.espèceByCD_REF));
  chips = $derived(buildActiveFilterChips(this.query, this.activiteLabels, this.especeLabels));

  private persistedNavigate: ReturnType<typeof rememberDossiersQuery>;

  constructor(getProps: () => ListDossiersProps) {
    this.getProps = getProps;
    // Saved preferences restore bare list URLs; the URL owns the applied query.
    this.persistedNavigate = rememberDossiersQuery(
      () => this.props.email ?? "",
      page,
      goto,
      () => navigating.type === "popstate",
    );
    this.trackQuery();
    this.trackFilters();
    this.trackFeedback();
    onDestroy(() => {
      this.searchVersion++;
      clearTimeout(this.statusTimer);
    });
  }

  /** Validated changes add a history entry; `replace` keeps live ones, like typing, in place. */
  navigate = (next: DossiersQuery, replace = false) => this.persistedNavigate(next, replace);
  onSort = (sort: SortKey, order: SortOrder) =>
    this.navigate({ ...copyDossiersQuery(this.query), sort, order });

  applySearch = async (next: DossiersQuery, replace = false) => {
    const version = ++this.searchVersion;
    await this.navigate(next, replace);
    if (version !== this.searchVersion || this.props.loading || this.props.loadError) return;
    this.pendingSearch = next;
  };

  private announce(query: DossiersQuery) {
    this.statusMessage = `${this.numberFiltered} ${serviceLabel(query.localisation, this.props.followedOnly)}`;
    clearTimeout(this.statusTimer);
    this.statusTimer = setTimeout(() => (this.statusMessage = ""), 400);
  }

  openFilters = () => {
    this.draft = copyDossiersQuery(this.query);
    this.filterParamsAtOpening = buildDossiersSearchParams({ ...this.query, page: 1 }).toString();
    this.drawerTargets.clear();
    this.drawerEntryAdded = false;
    this.modalOpen = true;
  };

  private filterTarget() {
    const unchanged =
      buildDossiersSearchParams({ ...this.draft, page: 1 }).toString() ===
      this.filterParamsAtOpening;
    return { ...copyDossiersQuery(this.draft), page: unchanged ? this.draft.page : 1 };
  }

  private async navigateToDraft(target = this.filterTarget()) {
    this.drawerTargets.add(buildDossiersSearchParams(target).toString());
    if (await this.navigate(target, this.drawerEntryAdded)) this.drawerEntryAdded = true;
  }

  closeFilters = () => {
    if (!this.modalOpen) return;
    this.modalOpen = false;
    void this.navigateToDraft();
  };

  applyFilters = () => {
    this.modalOpen = false;
    void this.applySearch({ ...copyDossiersQuery(this.draft), page: 1 }, this.drawerEntryAdded);
  };

  private trackQuery() {
    $effect(() => {
      if (this.query.espece.length > 0) untrack(() => void loadFilterSpecies().catch(() => {}));
    });
    $effect(() => {
      const params = buildDossiersSearchParams(this.query).toString();
      untrack(() => {
        // Any other navigation, such as a history traversal, replaces the draft being edited.
        if (
          this.modalOpen &&
          !this.drawerTargets.has(params) &&
          params !== buildDossiersSearchParams(this.filterTarget()).toString()
        )
          this.modalOpen = false;
      });
    });
  }

  private trackFilters() {
    $effect(() => {
      if (!this.modalOpen) return;
      const target = this.filterTarget();
      const timer = setTimeout(() => untrack(() => this.navigateToDraft(target)), 300);
      return () => clearTimeout(timer);
    });
  }

  private trackFeedback() {
    $effect(() => {
      const server = this.props.server;
      if (server.busy || this.props.loadError || !server.result || !this.pendingSearch) return;
      if (
        buildDossiersSearchParams(this.pendingSearch).toString() !==
        buildDossiersSearchParams(this.query).toString()
      )
        return;
      sendDossierSearchEvent(
        buildSearchEvent(this.query, this.numberFiltered, {
          instructeurCount: server.options?.instructeurs.length ?? 0,
          email: this.props.email ?? "",
          activiteLabelByCode: this.activiteLabels,
          especeLabelByCD_REF: this.especeLabels,
        }),
      );
      this.announce(this.query);
      this.pendingSearch = undefined;
    });
  }
}

export const createListControls = (getProps: () => ListDossiersProps) =>
  new DossiersControls(getProps);
