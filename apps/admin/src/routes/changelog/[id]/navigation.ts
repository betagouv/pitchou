import { beforeNavigate, goto, type BeforeNavigate } from "$app/navigation";
import { onMount } from "svelte";

type DraftNavigation = {
  hasUnsavedChanges: () => boolean;
  deleting: () => boolean;
  flush: () => Promise<void>;
  failed: () => boolean;
  missingDate: () => boolean;
  cleanupMedia: () => void;
};

export function guardDraftNavigation(draft: DraftNavigation) {
  let pending: { navigation: BeforeNavigate; resume: () => void } | undefined;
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
    const repeated = pending?.navigation.to?.url.href === to?.url.href;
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
    const resume = async () => {
      await restored;
      if (pending?.navigation !== navigation) return;
      // The save can report a missing entry before the deletion response arrives.
      if (draft.deleting() && draft.hasUnsavedChanges()) return;
      stayInEditor();
      if (location.href !== from.url.href || draft.hasUnsavedChanges()) return;
      if (navigation.type === "popstate") history.go(navigation.delta);
      else void goto(to.url);
    };
    pending = { navigation, resume };
    void draft.flush().then(resume);
  });

  function resumeAfterDeletion() {
    // A confirmed deletion makes waiting for the outstanding save unnecessary.
    if (!pending) return false;
    pending.resume();
    return true;
  }

  return { stayInEditor, resumeAfterDeletion };
}
