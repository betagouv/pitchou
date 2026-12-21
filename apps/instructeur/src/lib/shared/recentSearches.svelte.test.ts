import { afterEach, expect, test, vi } from "vitest";
import { store } from "#lib/state/store.svelte.ts";
import { sendDossierSearchEvent } from "./aarri.ts";
import { clearSessionOnLogoutNavigation, loadRecentSearches } from "./main.ts";

afterEach(() => {
  sendDossierSearchEvent.cancel();
  store.capabilities = {};
  store.recentSearches = undefined;
});

test("a late response cannot restore recent searches after logout", async () => {
  const pending = Promise.withResolvers<string[]>();
  store.capabilities = { listRecentSearches: () => pending.promise };
  const loading = loadRecentSearches();
  clearSessionOnLogoutNavigation();
  window.dispatchEvent(new Event("pagehide"));
  pending.resolve(["Marais"]);
  await loading;
  expect(store.recentSearches).toBeUndefined();
});

test("logout sends the last pending search once before clearing the suggestions", () => {
  const record = vi.fn().mockResolvedValue(undefined);
  store.capabilities = { creerEvenementMetrique: record };
  const details = { filters: { text: "Marais" }, resultCount: 2 };
  sendDossierSearchEvent(details);
  clearSessionOnLogoutNavigation();
  window.dispatchEvent(new Event("pagehide"));
  sendDossierSearchEvent.flush();
  expect(store.recentSearches).toBeUndefined();
  expect(record).toHaveBeenCalledExactlyOnceWith({ type: "rechercherDesDossiers", details });
});

test("only the latest request can update the suggestions", async () => {
  const first = Promise.withResolvers<string[]>();
  const second = Promise.withResolvers<string[]>();
  store.capabilities = {
    listRecentSearches: vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise),
  };
  const older = loadRecentSearches();
  const newer = loadRecentSearches();
  second.resolve(["Prairie"]);
  await newer;
  first.resolve(["Marais"]);
  await older;
  expect(store.recentSearches).toEqual(["Prairie"]);
});

test("a late response cannot replace a search recorded while loading", async () => {
  const pending = Promise.withResolvers<string[]>();
  const record = vi.fn().mockResolvedValue(undefined);
  store.capabilities = {
    listRecentSearches: () => pending.promise,
    creerEvenementMetrique: record,
  };
  store.recentSearches = ["Marais"];
  const loading = loadRecentSearches();
  const details = { filters: { text: "Prairie" }, resultCount: 0 };
  sendDossierSearchEvent(details);
  sendDossierSearchEvent.flush();
  pending.resolve(["Marais"]);
  await loading;
  expect(store.recentSearches).toEqual(["Prairie", "Marais"]);
  expect(record).toHaveBeenCalledExactlyOnceWith({ type: "rechercherDesDossiers", details });
});
