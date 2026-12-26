import { afterEach, expect, test, vi } from "vitest";
import { SvelteMap } from "svelte/reactivity";
import { RequestError } from "#lib/shared/http.ts";
import { setDossierFull, store } from "#lib/state/store.svelte.ts";
import { fakeDossierFull, fakeDossierSummary } from "../../routes/fakeDossier.ts";
import { refreshDossierFull, updateDossier, updateDossierNextDueDate } from "./dossier.ts";

vi.mock("$app/env/public", () => ({ PUBLIC_PITCHOU_ENV: "" }));
vi.mock("$app/navigation", () => ({ goto: vi.fn() }));

afterEach(() => {
  store.capabilities = {};
  store.fullDossiers.clear();
  store.readOnlyDossiers.clear();
  store.dossierSummaries.clear();
});

function startSave(fromList = true) {
  const dossier = fakeDossierFull({
    latestCommentaire: "Internal comment",
    next_due_date: new Date("2026-09-10"),
  });
  const { promise, reject } = Promise.withResolvers<void>();
  store.capabilities = { modifierDossier: vi.fn(() => promise) };
  setDossierFull(dossier);
  const saving = fromList
    ? updateDossierNextDueDate(dossier.id, null)
    : updateDossier(dossier, { next_due_date: null });
  expect(store.dossierSummaries.get(dossier.id)?.next_due_date).toBeNull();
  return {
    id: dossier.id,
    async fail() {
      reject(new Error("Save failed"));
      await expect(saving).rejects.toThrow("Save failed");
    },
  };
}

test("a failed deadline save cannot restore a dossier removed after a denied refresh", async () => {
  const { id, fail } = startSave();
  const denied = new RequestError(403, "Forbidden");
  store.capabilities.recupérerDossierComplet = vi.fn().mockRejectedValue(denied);
  await expect(refreshDossierFull(id)).rejects.toBe(denied);
  await fail();
  expect(store.dossierSummaries.has(id)).toBe(false);
  expect(store.fullDossiers.has(id)).toBe(false);
});

test.each([true, false])(
  "a failed save leaves a cleared list empty, fromList=%s",
  async (fromList) => {
    const { fail } = startSave(fromList);
    store.dossierSummaries.clear();
    await fail();
    expect(store.dossierSummaries.size).toBe(0);
  },
);

test.each([true, false])(
  "a failed save respects a restricted list, fromList=%s",
  async (fromList) => {
    const { id, fail } = startSave(fromList);
    const restricted = fakeDossierSummary({ id, access: "lecture", next_due_date: null });
    store.dossierSummaries = new SvelteMap([[id, restricted]]);
    await fail();
    expect(store.dossierSummaries.get(id)).toBe(restricted);
  },
);

test.each([true, false])(
  "a failed save cannot change another session, fromList=%s",
  async (fromList) => {
    const { id, fail } = startSave(fromList);
    store.capabilities = {};
    const fresh = fakeDossierFull({ id, next_due_date: null });
    setDossierFull(fresh);
    await fail();
    expect(store.fullDossiers.get(id)).toBe(fresh);
    expect(store.dossierSummaries.get(id)?.next_due_date).toBeNull();
  },
);

test.each([true, false])(
  "a confirmed empty deadline survives a late failure, fromList=%s",
  async (fromList) => {
    const { id, fail } = startSave(fromList);
    const fresh = fakeDossierFull({ id, next_due_date: null });
    store.capabilities.recupérerDossierComplet = vi.fn().mockResolvedValue(fresh);
    await refreshDossierFull(id);
    await fail();
    expect(store.fullDossiers.get(id)).toBe(fresh);
    expect(store.dossierSummaries.get(id)?.next_due_date).toBeNull();
  },
);

test.each([true, false])(
  "a newer deadline survives a late failure, fromList=%s",
  async (fromList) => {
    const { id, fail } = startSave(fromList);
    const date = new Date("2026-10-01");
    store.capabilities.modifierDossier = vi.fn().mockResolvedValue(undefined);
    const saving = updateDossierNextDueDate(id, date);
    await fail();
    await saving;
    expect(store.fullDossiers.get(id)?.next_due_date).toEqual(date);
    expect(store.dossierSummaries.get(id)?.next_due_date).toEqual(date);
  },
);

test("rolling back a deadline keeps a comment saved while the request was pending", async () => {
  const { id, fail } = startSave();
  setDossierFull({ ...store.fullDossiers.get(id)!, latestCommentaire: "Updated" });
  await fail();
  for (const cache of [store.fullDossiers, store.dossierSummaries]) {
    expect(cache.get(id)).toMatchObject({
      latestCommentaire: "Updated",
      next_due_date: new Date("2026-09-10"),
    });
  }
});
