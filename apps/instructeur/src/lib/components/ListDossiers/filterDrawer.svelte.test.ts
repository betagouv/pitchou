import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { userEvent } from "vitest/browser";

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
import { page as route } from "$app/state";
import { goto } from "$app/navigation";
import TousPage from "../../../routes/tous-les-dossiers/+page.svelte";
import { store } from "#lib/state/store.svelte.ts";
import { makeDossier, stubListRequests } from "./testHelpers.ts";
import { forgetLastDossiersPages } from "./requests.svelte.ts";

const state: Pick<typeof route, "url"> = route;
const origin = "http://localhost/tous-les-dossiers";
const drawer = () => screen.queryByRole("dialog", { name: "Tous les filtres" });
const debounce = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 350);
  });

beforeEach(() => {
  localStorage.clear();
  state.url = new URL(origin);
  vi.mocked(goto).mockImplementation(async (url) => {
    state.url = new URL(String(url), origin);
  });
  stubListRequests(() => ({ items: [makeDossier()], total: 40, scopeTotal: 40 }));
});
afterEach(() => {
  cleanup();
  forgetLastDossiersPages();
  store.dossierSummaries.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

async function openDrawer() {
  render(TousPage);
  await screen.findByTestId("card-dossier");
  const opener = screen.getByRole("button", { name: "Filtres" });
  opener.focus();
  await fireEvent.click(opener);
  return opener;
}

test("the drawer opened on a later page stays open while it reflects each ticked filter", async () => {
  state.url = new URL(`${origin}?page=3`);
  await openDrawer();
  await fireEvent.click(screen.getByRole("checkbox", { name: /^Instruction$/u }));
  await debounce();
  expect(drawer()).not.toBeNull();
  expect(state.url.searchParams.getAll("phase")).toEqual(["Instruction"]);
  expect(state.url.searchParams.has("page")).toBe(false);

  await fireEvent.click(screen.getByRole("checkbox", { name: /^Contrôle$/u }));
  await debounce();
  expect(drawer()).not.toBeNull();
  expect(state.url.searchParams.getAll("phase")).toEqual(["Instruction", "Contrôle"]);
});

test("a filter ticked while the previous one navigates keeps the drawer open", async () => {
  const landing = Promise.withResolvers<void>();
  vi.mocked(goto).mockImplementationOnce(async (url) => {
    await landing.promise;
    state.url = new URL(String(url), origin);
  });
  await openDrawer();
  await fireEvent.click(screen.getByRole("checkbox", { name: /^Instruction$/u }));
  await debounce();
  expect(goto).toHaveBeenCalledOnce();
  await fireEvent.click(screen.getByRole("checkbox", { name: /^Contrôle$/u }));
  landing.resolve();
  await expect.poll(() => state.url.searchParams.getAll("phase")).toEqual(["Instruction"]);
  expect(drawer()).not.toBeNull();
  await expect
    .poll(() => state.url.searchParams.getAll("phase"))
    .toEqual(["Instruction", "Contrôle"]);
  expect(drawer()).not.toBeNull();
});

test.each([
  [
    "« Voir N résultats »",
    () => fireEvent.click(screen.getByRole("button", { name: /^Voir 40/u })),
  ],
  ["« Fermer »", () => fireEvent.click(screen.getByRole("button", { name: "Fermer" }))],
  ["the backdrop", () => fireEvent.click(drawer()!)],
  ["Escape", () => userEvent.keyboard("{Escape}")],
])("closing the drawer with %s puts the focus back on « Filtres »", async (_, close) => {
  const opener = await openDrawer();
  expect(drawer()).not.toBeNull();
  await close();
  await expect.poll(drawer).toBeNull();
  expect(opener).toHaveFocus();
});

test("losing access during a filter change closes the drawer and removes the rows", async () => {
  const fetcher = stubListRequests(() => ({ items: [makeDossier()], total: 1, scopeTotal: 1 }));
  const answer = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (url) =>
    url.includes("phase=") ? new Response(null, { status: 403 }) : answer(url),
  );
  await openDrawer();
  await fireEvent.click(screen.getByRole("checkbox", { name: /^Instruction$/u }));
  await screen.findByText("Se reconnecter");
  expect(drawer()).toBeNull();
  expect(screen.queryByTestId("card-dossier")).toBeNull();
});

test("the results button waits for the draft's results before showing their count", async () => {
  const phaseResults = Promise.withResolvers<void>();
  const fetcher = stubListRequests((params) => ({
    items: [makeDossier()],
    total: params.has("phase") ? 7 : 40,
  }));
  const answer = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (url) => {
    if (url.includes("phase=")) await phaseResults.promise;
    return answer(url);
  });
  await openDrawer();
  expect(screen.getByRole("button", { name: "Voir 40 résultats" })).toBeTruthy();
  await fireEvent.click(screen.getByRole("checkbox", { name: /^Instruction$/u }));
  expect(screen.getByRole("button", { name: "Calcul des résultats…" })).toBeTruthy();
  await debounce();
  expect(state.url.searchParams.get("phase")).toBe("Instruction");
  expect(screen.getByRole("button", { name: "Calcul des résultats…" })).toBeTruthy();
  phaseResults.resolve();
  await screen.findByRole("button", { name: "Voir 7 résultats" });
});

test("« Voir N résultats » without any change keeps the page shown", async () => {
  state.url = new URL(`${origin}?page=3`);
  await openDrawer();
  await fireEvent.click(screen.getByRole("button", { name: /^Voir 40/u }));
  await expect.poll(drawer).toBeNull();
  expect(goto).not.toHaveBeenCalled();
  expect(state.url.searchParams.get("page")).toBe("3");
});

test("the results button no longer shows a count once the draft's results failed", async () => {
  const fetcher = stubListRequests(() => ({ items: [makeDossier()], total: 40, scopeTotal: 40 }));
  const answer = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (url) =>
    url.includes("phase=") ? new Response("Error", { status: 503 }) : answer(url),
  );
  await openDrawer();
  await fireEvent.click(screen.getByRole("checkbox", { name: /^Instruction$/u }));
  await debounce();
  await within(drawer()!).findByRole("button", { name: "Voir les résultats" });
  expect(within(drawer()!).getByRole("alert").textContent?.trim()).toBe(
    "Le chargement des résultats a échoué.",
  );
});
