import { afterEach, expect, test, vi } from "vitest";
import { SvelteMap } from "svelte/reactivity";
import { setDossierFull, store } from "#lib/state/store.svelte.ts";
import { fakeDossierFull } from "../../../routes/fakeDossier.ts";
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

function expectDeadline(date: Date | null) {
  expect(store.fullDossiers.get(id)?.next_due_date).toEqual(date);
  expect(store.dossierSummaries.get(id)?.next_due_date).toEqual(date);
}

test("a queued refresh supplies the rollback date when it starts during a save", async () => {
  const dossier = fakeDossierFull({ next_due_date: original });
  const first = Promise.withResolvers<typeof dossier>();
  const save = Promise.withResolvers<void>();
  const serverDate = new Date("2026-09-20");
  const load = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({
      ...dossier,
      next_due_date: serverDate,
      enjeu: true,
    });
  store.capabilities = { recupérerDossierComplet: load, modifierDossier: () => save.promise };
  setDossierFull(dossier);
  const earlier = refreshDossierFull(id);
  await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
  const queued = refreshDossierFull(id);
  const saving = updateDossier(dossier, { next_due_date: changed });
  first.resolve(dossier);
  await earlier;
  expect((await queued).next_due_date).toEqual(changed);
  save.reject(new Error("offline"));
  await expect(saving).rejects.toThrow("offline");
  expectDeadline(serverDate);
  expect(store.fullDossiers.get(id)?.enjeu).toBe(true);
});

test.each([true, false])(
  "a detail read keeps a deadline cleared while loading, cached=%s",
  async (cached) => {
    const dossier = fakeDossierFull({ next_due_date: original });
    setDossierFull(dossier);
    if (!cached) store.fullDossiers.delete(id);
    const read = Promise.withResolvers<typeof dossier>();
    const load = vi.fn(() => read.promise);
    store.capabilities = { recupérerDossierComplet: load, modifierDossier: async () => {} };
    const refresh = refreshDossierFull(id);
    await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
    await updateDossierNextDueDate(id, null);
    read.resolve({ ...dossier, enjeu: true });
    expect(await refresh).toMatchObject({ next_due_date: null, enjeu: true });
    expectDeadline(null);
  },
);

test("a failed save rolls back a pending date republished into a refreshed list", async () => {
  const dossier = fakeDossierFull({ next_due_date: original });
  const read = Promise.withResolvers<typeof dossier>();
  const save = Promise.withResolvers<void>();
  const load = vi.fn(() => read.promise);
  store.capabilities = { recupérerDossierComplet: load, modifierDossier: () => save.promise };
  setDossierFull(dossier);
  const summary = store.dossierSummaries.get(id)!;
  const refresh = refreshDossierFull(id);
  await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
  const saving = updateDossierNextDueDate(id, changed);
  store.dossierSummaries = new SvelteMap([[id, summary]]);
  read.resolve(dossier);
  await refresh;
  expectDeadline(changed);
  save.reject(new Error("offline"));
  await expect(saving).rejects.toThrow("offline");
  expectDeadline(original);
});
