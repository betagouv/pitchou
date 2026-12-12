<script lang="ts">
  import type { LoadError } from "./props.ts";

  let {
    loadError,
    busy,
    small = false,
    onRetry,
    onResetFilters,
  }: {
    loadError: LoadError;
    /** The next list is loading: the buttons keep their focus but wait for it */
    busy: boolean;
    small?: boolean;
    onRetry?: () => void;
    onResetFilters: () => void;
  } = $props();

  // Retrying a query the server rejected would fail again: only other filters can help.
  const action = $derived(
    loadError.kind === "invalidQuery"
      ? { label: "Réinitialiser les filtres", run: onResetFilters }
      : onRetry && { label: "Réessayer", run: onRetry },
  );
</script>

{#if action}
  <button
    type="button"
    class="fr-btn fr-btn--secondary {small ? 'fr-btn--sm fr-mt-1w' : 'fr-mt-2w'}"
    aria-disabled={busy}
    onclick={() => {
      if (!busy) action.run();
    }}>{action.label}</button
  >
{/if}
{#if loadError.kind === "sessionExpired"}
  <a class="fr-link fr-ml-2w" href="/auth/login">Se reconnecter</a>
{/if}
