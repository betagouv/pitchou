import { goto, invalidate } from "$app/navigation";
import { navigating, page } from "$app/state";
import { onDestroy } from "svelte";
import { pageHeader } from "#lib/pageHeader.svelte.ts";

export function createSuccessRedirect(refreshKey?: string, onInterrupted?: () => void) {
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });

  async function waitForNavigation() {
    let pending = navigating.complete;
    while (pending) {
      // SvelteKit rejects the previous navigation when a new one takes over.
      await pending.catch(() => undefined);
      if (navigating.complete === pending) break;
      pending = navigating.complete;
    }
  }

  return async (destination: string, message: string, onRetained?: () => void) => {
    // Let the admin's navigation finish first. Pagination can keep the form open.
    if (navigating.complete) await waitForNavigation();
    if (mounted) {
      await goto(destination, { refreshAll: !!refreshKey });
      // An interrupted goto can finish while Back is still loading. Keep the form disabled.
      if (navigating.complete) await waitForNavigation();
      else if (!page.error && page.url.pathname + page.url.search === destination) {
        pageHeader.showSaved(message);
        return;
      }
    }
    // Back may have loaded both client and server data before the write committed.
    onInterrupted?.();
    if (refreshKey) await invalidate(refreshKey, true);
    // History can return to an earlier visit to the same creation form.
    if (mounted) onRetained?.();
  };
}
