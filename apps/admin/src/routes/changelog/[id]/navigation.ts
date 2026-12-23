import { beforeNavigate, goto, type BeforeNavigate } from "$app/navigation";
import { onMount } from "svelte";

type DraftNavigation = {
  hasUnsavedChanges: () => boolean;
  flush: () => Promise<void>;
  failed: () => boolean;
  missingDate: () => boolean;
  cleanupMedia: () => void;
};

export function guardDraftNavigation(draft: DraftNavigation) {
  let pending: BeforeNavigate | undefined;
  let restored = Promise.resolve();
  const lifetime = new AbortController();

  function stayInEditor() {
    pending = undefined;
  }

  onMount(() => {
    // SvelteKit handles same-page fragment links without running beforeNavigate.
    document.addEventListener(
      "click",
      (event) => {
        const link = event.target instanceof Element && event.target.closest("a[href]");
        if (link instanceof HTMLAnchorElement && link.hash && link.pathname === location.pathname)
          stayInEditor();
      },
      { signal: lifetime.signal },
    );
    return () => {
      stayInEditor();
      lifetime.abort();
    };
  });

  beforeNavigate((navigation) => {
    const { from, to, willUnload, cancel } = navigation;
    const repeated = pending?.to?.url.href === to?.url.href;
    stayInEditor();
    if (!willUnload && from?.url.pathname === to?.url.pathname) return;
    if (!draft.hasUnsavedChanges()) {
      draft.cleanupMedia();
      return;
    }
    if (willUnload || !from || !to) {
      // The native unload prompt can be cancelled. Keep media available for undo.
      void draft.flush();
      return;
    }

    let warning;
    if (draft.failed())
      warning =
        "L’enregistrement a échoué. Quitter cette page sans enregistrer vos modifications ?";
    else if (draft.missingDate())
      warning = "La date est manquante. Quitter cette page sans enregistrer vos modifications ?";
    else if (repeated)
      warning = "L’enregistrement est en cours. Quitter cette page sans attendre la confirmation ?";
    if (warning) {
      if (!window.confirm(warning)) cancel();
      return;
    }

    cancel();
    pending = navigation;
    if (navigation.type === "popstate") {
      // Kit reverses a cancelled Back/Forward. Wait for the original entry before
      // replaying the traversal, so Forward still works after a successful Back.
      restored = new Promise<void>((resolve) => {
        window.addEventListener("popstate", () => resolve(), {
          once: true,
          signal: lifetime.signal,
        });
      });
    }
    void Promise.all([draft.flush(), restored]).then(() => {
      if (pending !== navigation) return;
      stayInEditor();
      if (location.href !== from.url.href || draft.hasUnsavedChanges()) return;
      if (navigation.type === "popstate") history.go(navigation.delta);
      else void goto(to.url);
    });
  });

  return stayInEditor;
}
