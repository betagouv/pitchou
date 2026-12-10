import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";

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
import { makeDossier, makeServerPage } from "./testHelpers.ts";
import { forgetLastDossiersPages } from "./requests.svelte.ts";

const state: Pick<typeof route, "url"> = route;
const origin = "http://localhost/tous-les-dossiers";
const storageKey = `pitchou:dossiers-query:${encodeURIComponent("test@example.fr")}:/tous-les-dossiers`;

function mockRequests() {
  const fetcher = vi.fn((url: string) =>
    Promise.resolve(
      Response.json(
        url.startsWith("/dossiers/page")
          ? makeServerPage({ items: [makeDossier({ name: "Representative" })], total: 1 })
          : { groupes: [], activites: [], assignedDepartments: [], instructeurs: [] },
      ),
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
const pageRequests = (fetcher: ReturnType<typeof mockRequests>) =>
  fetcher.mock.calls
    .map(([url]) => url)
    .filter((url) => url.startsWith("/dossiers/page"))
    .map((url) => new URL(url, origin).searchParams);

beforeEach(() => {
  localStorage.clear();
  state.url = new URL(origin);
  vi.mocked(goto).mockImplementation(async (url) => {
    state.url = new URL(String(url), origin);
  });
  store.identité = { email: "test@example.fr", groupesInstructeurs: [], estAdmin: false };
});
afterEach(() => {
  cleanup();
  forgetLastDossiersPages();
  store.identité = undefined;
  store.dossierSummaries.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

test("a bare server list URL restores the saved query and requests it", async () => {
  localStorage.setItem(storageKey, "phase=Instruction");
  const fetcher = mockRequests();
  render(TousPage);
  await expect.poll(() => state.url.searchParams.get("phase")).toBe("Instruction");
  expect(vi.mocked(goto).mock.calls[0][1]).toMatchObject({ replace: true });
  await expect
    .poll(() => pageRequests(fetcher).some((params) => params.get("phase") === "Instruction"))
    .toBe(true);
});

test("a server list search is saved with the current filters and replaces the history entry", async () => {
  state.url = new URL(`${origin}?phase=Instruction`);
  mockRequests();
  render(TousPage);
  await screen.findByText("Representative");
  await fireEvent.input(screen.getByRole("searchbox"), { target: { value: "marais" } });
  await expect.poll(() => state.url.searchParams.get("q")).toBe("marais");
  expect(state.url.searchParams.get("phase")).toBe("Instruction");
  expect(vi.mocked(goto).mock.lastCall?.[1]).toMatchObject({ replace: true });
  const saved = new URLSearchParams(localStorage.getItem(storageKey) ?? "");
  expect(saved.get("q")).toBe("marais");
  expect(saved.get("phase")).toBe("Instruction");
});

test("a saved query the server rejects is forgotten, and its filters can be reset", async () => {
  localStorage.setItem(storageKey, "q=marais&from=2026-02-30");
  const fetcher = mockRequests();
  const answer = fetcher.getMockImplementation()!;
  fetcher.mockImplementation((url) =>
    url.startsWith("/dossiers/page") && url.includes("from=")
      ? Promise.resolve(new Response("Date invalide", { status: 400 }))
      : answer(url),
  );
  render(TousPage);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Le lien de cette page contient des filtres non valides.");
  expect(screen.queryByRole("button", { name: "Réessayer" })).toBeNull();
  expect(localStorage.getItem(storageKey)).toBeNull();

  const reset = screen.getByRole("button", { name: "Réinitialiser les filtres" });
  reset.focus();
  await fireEvent.click(reset);
  await screen.findByText("Representative");
  expect(state.url.search).toBe("?q=marais");
  expect(vi.mocked(goto).mock.lastCall?.[1]).toMatchObject({ replace: true });
  expect(localStorage.getItem(storageKey)).toBe("q=marais");
  await expect
    .poll(() => document.activeElement)
    .toBe(screen.getByRole("region", { name: "Résultats de recherche pour «marais»" }));
});
