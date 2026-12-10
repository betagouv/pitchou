import { afterEach, expect, test, vi } from "vitest";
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
import { page as route } from "$app/state";
import { goto } from "$app/navigation";
import { store } from "#lib/state/store.svelte.ts";
import { sendDossierSearchEvent } from "#lib/shared/aarri.ts";
import TousPage from "../../../routes/tous-les-dossiers/+page.svelte";
import { dossierId, makeDossier, stubListRequests } from "./testHelpers.ts";
import { forgetLastDossiersPages } from "./requests.svelte.ts";

afterEach(() => {
  cleanup();
  forgetLastDossiersPages();
  store.dossierSummaries.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

test("only the latest search announces its own result count when navigations overlap", async () => {
  const routeState: Pick<typeof route, "url"> = route;
  routeState.url = new URL("http://localhost/tous-les-dossiers");
  const first = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();
  vi.mocked(goto)
    .mockImplementationOnce((url) => {
      routeState.url = new URL(String(url), "http://localhost/tous-les-dossiers");
      return first.promise;
    })
    .mockImplementationOnce((url) => {
      routeState.url = new URL(String(url), "http://localhost/tous-les-dossiers");
      return second.promise;
    });
  const dossiers = [
    makeDossier({ id: dossierId(1), name: "Marais" }),
    makeDossier({ id: dossierId(2), name: "Prairie" }),
  ];
  stubListRequests((params) => {
    const items = dossiers.filter(({ name }) => name!.includes(params.get("q") ?? ""));
    return { items, total: items.length, scopeTotal: dossiers.length };
  });
  render(TousPage);
  await screen.findByText("Prairie");
  const input = screen.getByRole("searchbox");
  await fireEvent.input(input, { target: { value: "Marais" } });
  await expect.poll(() => vi.mocked(goto).mock.calls.length).toBe(1);
  await fireEvent.input(input, { target: { value: "Prairie" } });
  await expect.poll(() => vi.mocked(goto).mock.calls.length).toBe(2);
  second.resolve();
  await expect.poll(() => vi.mocked(sendDossierSearchEvent).mock.calls.length).toBe(1);
  expect(sendDossierSearchEvent).toHaveBeenLastCalledWith(
    expect.objectContaining({
      filters: expect.objectContaining({ text: "Prairie" }),
      resultCount: 1,
    }),
  );
  first.resolve();
  await tick();
  expect(sendDossierSearchEvent).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId("card-dossier").textContent).toContain("Prairie");
});
