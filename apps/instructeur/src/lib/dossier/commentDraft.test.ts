import { afterEach, expect, test, vi } from "vitest";
import {
  readCommentDraft,
  reloadAfterAccessChange,
  takeCommentDraft,
  trackCommentDraft,
} from "./commentDraft.ts";

const email = "author@example.org";
const draft = { dossier: 12, email, newContent: "Brouillon", editingId: "2", editContent: "Suite" };

function reload() {
  const values = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    setItem: (key: string, value: string) => values.set(key, value),
    getItem: (key: string) => values.get(key),
    removeItem: (key: string) => values.delete(key),
  });
  const location = { pathname: "/dossier/12", reload: vi.fn() };
  vi.stubGlobal("location", location);
  vi.stubGlobal("window", { location });
  const stop = trackCommentDraft({ ...draft });
  reloadAfterAccessChange();
  stop();
  expect(location.reload).toHaveBeenCalledOnce();
  expect(values.size).toBe(1);
  return values;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("restores both drafts once and removes the stored copy at startup", () => {
  const stored = reload();
  readCommentDraft();
  expect(stored.size).toBe(0);
  const ownComment = {
    id: "2",
    content: "Initial",
    author_email: email,
    created_at: new Date(),
    updated_at: null,
  };
  expect(takeCommentDraft(12, email, [ownComment])).toEqual(draft);
  expect(takeCommentDraft(12, email, [ownComment])).toBeUndefined();
});

test("drops a pending edit when the original comment is no longer available", () => {
  reload();
  readCommentDraft();
  expect(takeCommentDraft(12, email, [])).toEqual({ ...draft, editingId: null, editContent: "" });
});

test("does not restore across accounts, dossiers or a late reload", () => {
  reload();
  readCommentDraft();
  expect(takeCommentDraft(12, "other@example.org", [])).toBeUndefined();
  reload();
  readCommentDraft();
  expect(takeCommentDraft(13, email, [])).toBeUndefined();
  vi.useFakeTimers();
  const stored = reload();
  vi.advanceTimersByTime(60_001);
  readCommentDraft();
  expect(stored.size).toBe(0);
  expect(takeCommentDraft(12, email, [])).toBeUndefined();
});
