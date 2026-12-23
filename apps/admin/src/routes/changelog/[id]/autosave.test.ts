import { expect, test, vi } from "vitest";
import { Autosave } from "./autosave.svelte.ts";

test("undoing before the debounce expires skips the write", async () => {
  vi.useFakeTimers();
  try {
    let title = "Initial";
    const save = vi.fn(async () => {});
    const autosave = new Autosave({
      snapshot: () => title,
      equals: (a, b) => a === b,
      canSave: () => true,
      save,
      delay: 800,
    });
    autosave.lastSaved = title;
    title = "Provisoire";
    autosave.schedule();
    title = "Initial";
    await vi.advanceTimersByTimeAsync(800);
    expect(save).not.toHaveBeenCalled();
    expect(autosave.state).toBe("saved");
  } finally {
    vi.useRealTimers();
  }
});
