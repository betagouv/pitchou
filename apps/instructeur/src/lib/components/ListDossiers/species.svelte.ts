import { onMount, tick } from "svelte";
import { store } from "#lib/state/store.svelte.ts";
import { loadEspecesProtegeesList } from "#lib/especes/activitesMethodesMoyensDePoursuite.ts";

let pending: ReturnType<typeof loadEspecesProtegeesList> | undefined;

export function loadFilterSpecies() {
  if (store.espèceByCD_REF) return Promise.resolve();
  pending ??= loadEspecesProtegeesList().finally(() => {
    pending = undefined;
  });
  return pending;
}

export function createSpeciesLoader() {
  let error = $state(false);
  let loading = $state(false);
  // Counts the failures, so each one is announced again.
  let failures = $state(0);
  async function load() {
    loading = true;
    try {
      await loadFilterSpecies();
      error = false;
    } catch {
      error = true;
      failures++;
    } finally {
      loading = false;
    }
  }
  /** A failed load keeps the retry button; a successful one replaces it, so focus moves on. */
  async function retry(next: () => HTMLElement | undefined) {
    if (loading) return;
    await load();
    await tick();
    if (!error && document.activeElement === document.body) next()?.focus();
  }
  onMount(() => {
    void load();
  });
  return {
    retry,
    get error() {
      return error;
    },
    get loading() {
      return loading;
    },
    get failures() {
      return failures;
    },
  };
}
