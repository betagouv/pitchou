import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { page } from "vitest/browser";
import { tick } from "svelte";
import "@gouvfr/dsfr/dist/dsfr.css";
import "../../../app.css";

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));
vi.mock("$app/state", async () => {
  const { reactive } = await import("../../../../tests/helpers/reactive.svelte.ts");
  return {
    page: reactive({ url: new URL("http://localhost/mes-dossiers") }),
    navigating: reactive({ type: null }),
  };
});
vi.mock("#lib/shared/aarri.ts", () => ({
  sendDossierSearchEvent: vi.fn(),
  sendEvenement: vi.fn(),
}));

import { goto } from "$app/navigation";
import { page as route } from "$app/state";
import { store } from "#lib/state/store.svelte.ts";
import MesPage from "../../../routes/mes-dossiers/+page.svelte";
import TousPage from "../../../routes/tous-les-dossiers/+page.svelte";
import { dossierId, makeDossier, stubListRequests } from "./testHelpers.ts";
import { forgetLastDossiersPages } from "./requests.svelte.ts";

const routeState: Pick<typeof route, "url"> = route;
const dossiers = Array.from({ length: 60 }, (_, i) =>
  makeDossier({
    id: dossierId(i + 1),
    access: "complet",
    departments: ["44"],
    name: `Projet ${String(i + 1).padStart(2, "0")}`,
  }),
);

/** Serves the requested page of the 60 dossiers, as the server paginates them. */
function stubPages() {
  stubListRequests((params) => {
    const page = Number(params.get("page") ?? 1);
    const pageSize = Number(params.get("pageSize") ?? 10);
    const items = dossiers.slice(pageSize * (page - 1), pageSize * page);
    return { items, total: dossiers.length, scopeTotal: dossiers.length };
  });
}

afterEach(async () => {
  cleanup();
  forgetLastDossiersPages();
  store.dossierSummaries.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  await page.viewport(1280, 720);
});

async function followNavigation() {
  routeState.url = new URL(vi.mocked(goto).mock.lastCall![0].toString(), "http://localhost");
  await tick();
  return routeState.url.searchParams;
}

test.each([
  ["mes-dossiers", MesPage],
  ["tous-les-dossiers", TousPage],
] as const)(
  "%s changes page size, resets the page and preserves search/sort",
  async (path, Page) => {
    stubPages();
    routeState.url = new URL(
      `http://localhost/${path}?q=Projet&sort=nextDueDate&order=asc&pageSize=25&page=3`,
    );
    render(Page);
    await screen.findByText("Projet 51");
    expect(screen.getAllByTestId("card-dossier")).toHaveLength(10);
    expect(screen.queryByText(/Page \d+ sur \d+/u)).toBeNull();
    await page.getByRole("combobox", { name: "Dossiers par page" }).click();
    expect(screen.getAllByRole("option").map((option) => option.textContent?.trim())).toEqual([
      "10",
      "25",
      "50",
      "100",
    ]);
    await page.getByRole("option", { name: "50", exact: true }).click();
    const params = await followNavigation();
    expect(params.get("page")).toBeNull();
    expect(params.get("pageSize")).toBe("50");
    expect(params.get("q")).toBe("Projet");
    expect(params.get("sort")).toBe("nextDueDate");
    expect(params.get("order")).toBe("asc");
    await expect.poll(() => screen.getAllByTestId("card-dossier")).toHaveLength(50);
    expect(screen.queryByText(/Page \d+ sur \d+/u)).toBeNull();
    await page.getByRole("button", { name: "Page suivante" }).click();
    const nextPageParams = await followNavigation();
    expect(nextPageParams.get("pageSize")).toBe("50");
    expect(nextPageParams.get("page")).toBe("2");
    await expect.poll(() => screen.getAllByTestId("card-dossier")).toHaveLength(10);
    expect(screen.getByRole("region", { name: "Résultats de recherche pour «Projet»" })).toBe(
      document.activeElement,
    );
    await page.getByRole("combobox", { name: "Dossiers par page" }).click();
    await page.getByRole("option", { name: "100", exact: true }).click();
    await followNavigation();
    await expect.poll(() => screen.getAllByTestId("card-dossier")).toHaveLength(60);
    const selectedSize = screen
      .getByRole("combobox", { name: "Dossiers par page" })
      .querySelector<HTMLElement>(".truncate")!;
    expect(selectedSize.textContent?.trim()).toBe("100");
    expect(selectedSize.scrollWidth).toBeLessThanOrEqual(selectedSize.clientWidth);
    expect(screen.queryByRole("navigation", { name: "Pagination" })).toBeNull();
  },
);

test("page-size selector remains available for an empty list on mobile", async () => {
  await page.viewport(390, 844);
  routeState.url = new URL("http://localhost/mes-dossiers?pageSize=100&page=99");
  stubListRequests(() => ({ page: 1 }));
  render(MesPage);
  await screen.findByText(/Vous ne suivez aucun dossier/u);
  expect(screen.queryByText(/Page \d+ sur \d+/u)).toBeNull();
  const selector = screen.getByRole("combobox", { name: "Dossiers par page" });
  expect(selector.textContent).toContain("100");
  const selectedSize = selector.querySelector<HTMLElement>(".truncate")!;
  expect(selectedSize.scrollWidth).toBeLessThanOrEqual(selectedSize.clientWidth);
  expect(selector.getBoundingClientRect().right).toBeLessThanOrEqual(390);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
});

test("a page change moves the focus to the results once the page arrived", async () => {
  stubPages();
  const serve = vi.mocked(fetch);
  const held = Promise.withResolvers<void>();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("page=2")) await held.promise;
      return serve(url);
    }),
  );
  routeState.url = new URL("http://localhost/tous-les-dossiers");
  render(TousPage);
  await screen.findByText("Projet 01");
  const results = screen.getByRole("region", { name: "Liste des dossiers" });
  const current = screen.getByRole("button", { name: "1" });
  current.focus();
  await fireEvent.click(current);
  await tick();
  expect(goto).not.toHaveBeenCalled();
  expect(results).not.toBe(document.activeElement);

  await page.getByRole("button", { name: "Page suivante" }).click();
  await followNavigation();
  await expect.poll(() => results.getAttribute("aria-busy")).toBe("true");
  await tick();
  expect(results).not.toBe(document.activeElement);
  expect(screen.getByText("Projet 01")).toBeTruthy();
  held.resolve();
  await screen.findByText("Projet 11");
  await expect.poll(() => document.activeElement).toBe(results);
});

test("a page chosen while another one loads takes the focus once it arrives, and only then", async () => {
  stubPages();
  const serve = vi.mocked(fetch);
  const held = Promise.withResolvers<void>();
  const fetcher = vi.fn(async (url: string) => {
    if (url.includes("page=2")) await held.promise;
    return serve(url);
  });
  vi.stubGlobal("fetch", fetcher);
  routeState.url = new URL("http://localhost/tous-les-dossiers");
  render(TousPage);
  await screen.findByText("Projet 01");
  const results = screen.getByRole("region", { name: "Liste des dossiers" });
  await page.getByRole("button", { name: "Page suivante" }).click();
  await followNavigation();
  await expect.poll(() => results.getAttribute("aria-busy")).toBe("true");
  await page.getByRole("button", { name: "3", exact: true }).click();
  await followNavigation();
  await screen.findByText("Projet 21");
  await expect.poll(() => document.activeElement).toBe(results);

  results.blur();
  routeState.url = new URL("http://localhost/tous-les-dossiers?page=3&sort=nextDueDate&order=asc");
  await expect
    .poll(() => fetcher.mock.calls.some(([url]) => url.includes("sort=nextDueDate")))
    .toBe(true);
  await expect.poll(() => results.getAttribute("aria-busy")).toBe("false");
  await tick();
  expect(document.activeElement).toBe(document.body);
  held.resolve();
});
