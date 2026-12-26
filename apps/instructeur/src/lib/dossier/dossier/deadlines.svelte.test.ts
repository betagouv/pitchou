import { afterEach, expect, test, vi } from "vitest";
import { RequestError } from "#lib/shared/http.ts";
import { setDossierFull, store } from "#lib/state/store.svelte.ts";
import { fakeDossierFull, fakeDossierSummary } from "../../../routes/fakeDossier.ts";
import { refreshDossierFull, updateDossier, updateDossierNextDueDate } from "../dossier.ts";

vi.mock("$app/env/public", () => ({ PUBLIC_PITCHOU_ENV: "" }));
vi.mock("$app/navigation", () => ({ goto: vi.fn() }));

const original = new Date("2026-09-10");
const changed = new Date("2026-10-01");
const { id } = fakeDossierFull();

afterEach(() => {
  store.capabilities = {};
  store.fullDossiers.clear();
  store.readOnlyDossiers.clear();
  store.dossierSummaries.clear();
});

function startEdit() {
  const held = Promise.withResolvers<void>();
  const modify = vi
    .fn<NonNullable<typeof store.capabilities.modifierDossier>>()
    .mockReturnValueOnce(held.promise)
    .mockResolvedValue(undefined);
  store.capabilities = { modifierDossier: modify };
  const dossier = fakeDossierFull({ next_due_date: original });
  setDossierFull(dossier);
  const first = updateDossier(dossier, { next_due_date: changed });
  return { held, modify, first };
}

function expectDeadline(date: Date | null) {
  expect(store.fullDossiers.get(id)?.next_due_date).toEqual(date);
  expect(store.dossierSummaries.get(id)?.next_due_date).toEqual(date);
}

test("a header edit waits for Instruction while other fields and dossiers save immediately", async () => {
  const { held, modify, first } = startEdit();
  const second = updateDossierNextDueDate(id, null);
  expectDeadline(null);
  await updateDossier(store.fullDossiers.get(id)!, { enjeu: true });
  const other = fakeDossierFull({ id: 124 as typeof id });
  setDossierFull(other);
  await updateDossierNextDueDate(other.id, changed);
  expect(modify).toHaveBeenCalledTimes(3);
  held.resolve();
  await Promise.all([first, second]);
  expect(modify).toHaveBeenLastCalledWith(id, { next_due_date: null });
  expectDeadline(null);
  expect(store.fullDossiers.get(id)?.enjeu).toBe(true);
});

test("two failed saves restore the confirmed date, even with no full dossier", async () => {
  const held = Promise.withResolvers<void>();
  const last = Promise.withResolvers<void>();
  const modify = vi.fn().mockReturnValueOnce(held.promise).mockReturnValueOnce(last.promise);
  store.capabilities = { modifierDossier: modify };
  store.dossierSummaries.set(
    id,
    fakeDossierSummary({ access: "complet", next_due_date: original }),
  );
  const first = updateDossierNextDueDate(id, changed);
  const second = updateDossierNextDueDate(id, null);
  held.reject(new Error("first"));
  await expect(first).rejects.toThrow("first");
  last.reject(new Error("second"));
  await expect(second).rejects.toThrow("second");
  expect(store.dossierSummaries.get(id)?.next_due_date).toEqual(original);
  expect(store.fullDossiers.has(id)).toBe(false);
});

test("a failed clear restores the first successful date after a detail refresh", async () => {
  const { held, modify, first } = startEdit();
  const last = Promise.withResolvers<void>();
  modify.mockReturnValueOnce(last.promise);
  const clear = updateDossierNextDueDate(id, null);
  store.capabilities.recupérerDossierComplet = vi
    .fn()
    .mockResolvedValue(fakeDossierFull({ next_due_date: original, enjeu: true }));
  await refreshDossierFull(id);
  expectDeadline(null);
  held.resolve();
  await first;
  last.reject(new Error("clear"));
  await expect(clear).rejects.toThrow("clear");
  expectDeadline(changed);
  expect(store.fullDossiers.get(id)?.enjeu).toBe(true);
});

test("a denied detail read cancels queued edits", async () => {
  const { held, modify, first } = startEdit();
  const queued = updateDossierNextDueDate(id, null);
  const denied = new RequestError(403, "Forbidden");
  store.capabilities.recupérerDossierComplet = vi.fn().mockRejectedValue(denied);
  await expect(refreshDossierFull(id)).rejects.toBe(denied);
  held.resolve();
  await first;
  await expect(queued).rejects.toThrow();
  expect(modify).toHaveBeenCalledOnce();
  expect(store.fullDossiers.has(id)).toBe(false);
  expect(store.dossierSummaries.has(id)).toBe(false);
});

test("a new session can save immediately and old queued edits never run", async () => {
  const { held, modify, first } = startEdit();
  const queued = updateDossierNextDueDate(id, null);
  const fresh = vi.fn().mockResolvedValue(undefined);
  store.capabilities = { modifierDossier: fresh };
  setDossierFull(fakeDossierFull());
  await updateDossierNextDueDate(id, original);
  held.resolve();
  await first;
  await expect(queued).rejects.toThrow();
  expect(modify).toHaveBeenCalledOnce();
  expect(fresh).toHaveBeenCalledOnce();
  expectDeadline(original);
});

test.each(["lecture", "lecture_complete"] as const)(
  "a %s refresh keeps its own date and cancels queued edits",
  async (access) => {
    const { held, modify, first } = startEdit();
    const queued = updateDossierNextDueDate(id, null);
    const fresh = fakeDossierFull({ access, next_due_date: original });
    store.capabilities.recupérerDossierComplet = vi.fn().mockResolvedValue(fresh);
    expect(await refreshDossierFull(id)).toBe(fresh);
    held.resolve();
    await first;
    await expect(queued).rejects.toThrow();
    expect(modify).toHaveBeenCalledOnce();
    const cache = access === "lecture" ? store.readOnlyDossiers : store.fullDossiers;
    expect(cache.get(id)).toBe(fresh);
  },
);

test("a stale detail read cannot undo a save confirmed while the next edit waits", async () => {
  const { held, modify, first } = startEdit();
  const last = Promise.withResolvers<void>();
  modify.mockReturnValueOnce(last.promise);
  const clear = updateDossierNextDueDate(id, null);
  const read = Promise.withResolvers<ReturnType<typeof fakeDossierFull>>();
  const load = vi.fn().mockReturnValue(read.promise);
  store.capabilities.recupérerDossierComplet = load;
  const refresh = refreshDossierFull(id);
  await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
  held.resolve();
  await first;
  read.resolve(fakeDossierFull({ next_due_date: original, enjeu: true }));
  await refresh;
  expectDeadline(null);
  last.reject(new Error("clear"));
  await expect(clear).rejects.toThrow("clear");
  expectDeadline(changed);
  expect(store.fullDossiers.get(id)?.enjeu).toBe(true);
});

test("a denied save prevents the queued request and restores the previous date", async () => {
  const { held, modify, first } = startEdit();
  const queued = updateDossierNextDueDate(id, null);
  held.reject(new RequestError(403, "Forbidden"));
  await expect(first).rejects.toThrow("Forbidden");
  await expect(queued).rejects.toThrow();
  expect(modify).toHaveBeenCalledOnce();
  expectDeadline(original);
});
