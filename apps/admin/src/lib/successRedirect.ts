import { goto } from "$app/navigation";
import { navigating, page } from "$app/state";
import { onDestroy } from "svelte";
import { pageHeader } from "#lib/pageHeader.svelte.ts";

export function createSuccessRedirect() {
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });

  return async (destination: string, message: string) => {
    // Let the admin's navigation finish first. Pagination can keep the form open.
    let pending = navigating.complete;
    while (mounted && pending) {
      // SvelteKit rejects the previous navigation when a new one takes over.
      await pending.catch(() => undefined);
      if (navigating.complete === pending) break;
      pending = navigating.complete;
    }
    if (!mounted) return;
    await goto(destination);
    if (page.url.pathname === destination) pageHeader.showSaved(message);
  };
}
