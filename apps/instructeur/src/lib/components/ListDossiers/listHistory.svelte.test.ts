import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { page } from "vitest/browser";
import { tick } from "svelte";

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));
vi.mock("$app/state", async () => {
  const { reactive } = await import("../../../../tests/helpers/reactive.svelte.ts");
  return {
    page: reactive({ url: new URL("http://localhost/tous-les-dossiers") }),
    navigating: reactive({ type: null }),
  };
});
vi.mock("#lib/shared/aarri.ts", () => ({
  sendEvenement: vi.fn(),
  sendDossierSearchEvent: vi.fn(),
}));
import { navigating, page as route } from "$app/state";
import { goto } from "$app/navigation";
import TousPage from "../../../routes/tous-les-dossiers/+page.svelte";
import { store } from "#lib/state/store.svelte.ts";
import { makeDossier, stubListRequests } from "./testHelpers.ts";
import { forgetLastDossiersPages } from "./requests.svelte.ts";

const state: Pick<typeof route, "url"> = route;
const navigation = navigating as { type: string | null };
const origin = "http://localhost/tous-les-dossiers";
const storageKey = `pitchou:dossiers-query:${encodeURIComponent("test@example.fr")}:/tous-les-dossiers`;
const debounce = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 350);
  });

const navigations = () => vi.mocked(goto).mock.calls.map(([url]) => String(url));
const historyModes = () =>
  vi.mocked(goto).mock.calls.map(([, options]) => (options?.replace ? "replace" : "push"));

beforeEach(() => {
  localStorage.clear();
  navigation.type = null;
  state.url = new URL(origin);
  vi.mocked(goto).mockImplementation(async (url) => {
    state.url = new URL(String(url), origin);
  });
  store.identité = { email: "test@example.fr", groupesInstructeurs: [], estAdmin: false };
  stubListRequests(() => ({ items: [makeDossier()], total: 40, scopeTotal: 40 }));
});
afterEach(() => {
  cleanup();
  forgetLastDossiersPages();
  navigation.type = null;
  store.identité = undefined;
  store.dossierSummaries.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

test("validated actions add a history entry while search typing and page size replace it", async () => {
  state.url = new URL(`${origin}?phase=Instruction`);
  render(TousPage);
  await screen.findByTestId("card-dossier");

  await fireEvent.click(screen.getByRole("button", { name: "Dossiers à enjeux" }));
  await fireEvent.click(screen.getByRole("button", { name: "Retirer le filtre Instruction" }));
  await fireEvent.click(screen.getByRole("button", { name: /^Tri :/u }));
  await fireEvent.click(
    screen.getByRole("menuitemradio", { name: "Date d’échéance : les plus urgentes" }),
  );
  await fireEvent.click(screen.getByRole("button", { name: "Page suivante" }));
  expect(historyModes()).toEqual(["push", "push", "push", "push"]);

  await fireEvent.input(screen.getByRole("searchbox"), { target: { value: "marais" } });
  await expect.poll(() => state.url.searchParams.get("q")).toBe("marais");
  await page.getByRole("combobox", { name: "Dossiers par page" }).click();
  await page.getByRole("option", { name: "25", exact: true }).click();
  await expect.poll(() => state.url.searchParams.get("pageSize")).toBe("25");
  expect(historyModes().slice(4)).toEqual(["replace", "replace"]);
});

test("the drawer adds one history entry for its live changes, and a shown target is not navigated to", async () => {
  render(TousPage);
  await screen.findByTestId("card-dossier");
  await fireEvent.click(screen.getByRole("button", { name: "Filtres" }));
  await debounce();
  expect(goto).not.toHaveBeenCalled();

  await fireEvent.click(screen.getByRole("checkbox", { name: /^Instruction$/u }));
  await debounce();
  await fireEvent.click(screen.getByRole("checkbox", { name: /^Contrôle$/u }));
  await debounce();
  await fireEvent.click(screen.getByRole("button", { name: /^Voir 40 résultats$/u }));
  await tick();
  expect(historyModes()).toEqual(["push", "replace"]);
  expect(state.url.searchParams.getAll("phase")).toEqual(["Instruction", "Contrôle"]);

  await fireEvent.click(screen.getByRole("button", { name: /^Filtres/u }));
  await fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
  await fireEvent.click(screen.getByRole("button", { name: /^Tri :/u }));
  await fireEvent.click(
    screen.getByRole("menuitemradio", { name: "Date de création du dossier : les plus récentes" }),
  );
  await tick();
  expect(goto).toHaveBeenCalledTimes(2);
});

test("going back to an entry without query keeps it instead of restoring the saved query", async () => {
  state.url = new URL(`${origin}?phase=Instruction`);
  render(TousPage);
  await screen.findByTestId("card-dossier");
  expect(localStorage.getItem(storageKey)).toBe("phase=Instruction");

  navigation.type = "popstate";
  state.url = new URL(origin);
  await tick();
  navigation.type = null;
  await debounce();
  expect(navigations()).toEqual([]);
  expect(state.url.search).toBe("");
  expect(localStorage.getItem(storageKey)).toBe("");
});
