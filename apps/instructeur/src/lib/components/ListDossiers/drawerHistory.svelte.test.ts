import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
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
const drawer = () => screen.queryByRole("dialog", { name: "Tous les filtres" });
const debounce = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 350);
  });

beforeEach(() => {
  navigation.type = null;
  state.url = new URL(origin);
  vi.mocked(goto).mockImplementation(async (url) => {
    state.url = new URL(String(url), origin);
  });
  stubListRequests(() => ({ items: [makeDossier()], total: 40, scopeTotal: 40 }));
});
afterEach(() => {
  cleanup();
  forgetLastDossiersPages();
  navigation.type = null;
  store.dossierSummaries.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

/** Opens the drawer, lets its first debounce pass, then ticks « Instruction » and lets it land */
async function tickInstruction() {
  render(TousPage);
  await screen.findByTestId("card-dossier");
  await fireEvent.click(screen.getByRole("button", { name: "Filtres" }));
  await debounce();
  await fireEvent.click(screen.getByRole("checkbox", { name: /^Instruction$/u }));
  await debounce();
  expect(state.url.searchParams.get("phase")).toBe("Instruction");
  expect(drawer()).not.toBeNull();
}

async function arrive(type: string, url: string) {
  vi.mocked(goto).mockClear();
  navigation.type = type;
  state.url = new URL(url);
  await tick();
  navigation.type = null;
}

test("going back closes the drawer, even on the entry it opened on, and navigates no more", async () => {
  await tickInstruction();
  await arrive("popstate", origin);
  await expect.poll(drawer).toBeNull();
  await debounce();
  expect(goto).not.toHaveBeenCalled();
  expect(state.url.search).toBe("");
});

test("another navigation to the entry the drawer opened on closes it", async () => {
  await tickInstruction();
  await arrive("link", origin);
  await expect.poll(drawer).toBeNull();
  await debounce();
  expect(goto).not.toHaveBeenCalled();
});

test("a target the drawer reached no longer keeps it open", async () => {
  await tickInstruction();
  await fireEvent.click(screen.getByRole("checkbox", { name: /^Instruction$/u }));
  await debounce();
  expect(state.url.searchParams.has("phase")).toBe(false);
  expect(drawer()).not.toBeNull();
  await arrive("link", `${origin}?phase=Instruction`);
  await expect.poll(drawer).toBeNull();
  await debounce();
  expect(goto).not.toHaveBeenCalled();
});
