import type { DossierCommentaire } from "@pitchou/types/capabilities.ts";

type Draft = {
  dossier: number;
  email: string;
  newContent: string;
  editingId: string | null;
  editContent: string;
};

const key = "pitchou:comment-before-access-refresh";
let active: Draft | undefined;
let pending: Draft | undefined;

// Read once on startup, even when the new session cannot open the dossier.
export function readCommentDraft() {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    sessionStorage.removeItem(key);
    const { draft, path, expires } = JSON.parse(raw);
    if (path === location.pathname && Date.now() < expires) pending = draft;
  } catch {
    // Storage can be disabled. Never block access revalidation.
  }
}

export function trackCommentDraft(draft: Draft) {
  if (!draft.editingId) draft.editContent = "";
  active = draft;
  return () => {
    if (active === draft) active = undefined;
  };
}

export function reloadAfterAccessChange() {
  if (active && (active.newContent.trim() || active.editingId)) {
    try {
      sessionStorage.setItem(
        key,
        JSON.stringify({ draft: active, path: location.pathname, expires: Date.now() + 60_000 }),
      );
    } catch {
      // A storage failure must not keep revoked data on screen.
    }
  }
  window.location.reload();
}

// Only restore after the server has returned the thread to the same author.
export function takeCommentDraft(dossier: number, email: string, comments: DossierCommentaire[]) {
  const draft = pending;
  pending = undefined;
  if (draft?.dossier !== dossier || draft.email !== email) return;
  if (!comments.some((item) => item.id === draft.editingId && item.author_email === email)) {
    draft.editingId = null;
    draft.editContent = "";
  }
  return draft;
}
