import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/svelte";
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
import { page as route } from "$app/state";
import { goto } from "$app/navigation";
import TousPage from "../../../routes/tous-les-dossiers/+page.svelte";
import { store } from "#lib/state/store.svelte.ts";
import { makeDossier, stubListRequests } from "./testHelpers.ts";
import { forgetLastDossiersPages } from "./requests.svelte.ts";

const state: Pick<typeof route, "url"> = route;
const origin = "http://localhost/tous-les-dossiers";

/** Serves `name` as the only dossier, then holds the next page requests until released */
function serve(name: string) {
  const fetcher = stubListRequests(() => ({ items: [makeDossier({ name })], total: 1 }));
  const answer = fetcher.getMockImplementation()!;
  const held = Promise.withResolvers<void>();
  return {
    hold: () =>
      fetcher.mockImplementation(async (url) => {
        if (url.startsWith("/dossiers/page")) await held.promise;
        return answer(url);
      }),
    release: held.resolve,
  };
}

beforeEach(() => {
  localStorage.clear();
  state.url = new URL(`${origin}?phase=Instruction`);
  vi.mocked(goto).mockImplementation(async (url) => {
    state.url = new URL(String(url), origin);
  });
});
afterEach(() => {
  cleanup();
  forgetLastDossiersPages();
  store.dossierSummaries.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

test("a list mounted again on the same query shows its last page at once while it reloads", async () => {
  serve("Last shown project");
  render(TousPage);
  await screen.findByText("Last shown project");
  cleanup();

  const reload = serve("Reloaded project");
  reload.hold();
  render(TousPage);
  await tick();
  expect(screen.getByText("Last shown project")).toBeTruthy();
  expect(screen.getByText("Actualisation des dossiers…")).toBeTruthy();
  expect(screen.queryByText("Chargement des dossiers…")).toBeNull();
  expect(store.dossierSummaries.get(makeDossier().id)?.name).toBe("Last shown project");
  reload.release();
  await screen.findByText("Reloaded project");
});

test("another query waits for its own page", async () => {
  serve("Last shown project");
  render(TousPage);
  await screen.findByText("Last shown project");
  cleanup();

  state.url = new URL(`${origin}?phase=Contrôle`);
  serve("Other project").hold();
  render(TousPage);
  await tick();
  expect(screen.getByText("Chargement des dossiers…")).toBeTruthy();
  expect(screen.queryByText("Last shown project")).toBeNull();
});

test("denied filter options invalidate the cached page even if the rows succeed", async () => {
  serve("Last shown project");
  render(TousPage);
  await screen.findByText("Last shown project");
  cleanup();

  const fetcher = stubListRequests(() => ({ items: [makeDossier()] }));
  const answer = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (url) =>
    url.startsWith("/dossiers/options") ? new Response(null, { status: 403 }) : answer(url),
  );
  render(TousPage);
  await screen.findByRole("alert");
  cleanup();

  const reload = serve("New project");
  reload.hold();
  render(TousPage);
  await tick();
  expect(screen.queryByText("Last shown project")).toBeNull();
  reload.release();
  await screen.findByText("New project");
});
