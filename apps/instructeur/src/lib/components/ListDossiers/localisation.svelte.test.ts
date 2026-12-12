import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import "@gouvfr/dsfr/dist/dsfr.min.css";
import "@gouvfr/dsfr/dist/utility/utility.min.css";
import "../../../app.css";

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));
vi.mock("$app/state", async () => {
  const { reactive } = await import("../../../../tests/helpers/reactive.svelte.ts");
  return {
    page: reactive({ url: new URL("http://localhost/tous-les-dossiers") }),
    navigating: reactive({ type: null }),
  };
});
vi.mock("#lib/shared/aarri.ts", () => ({
  sendDossierSearchEvent: vi.fn(),
  sendEvenement: vi.fn(),
}));

import { goto } from "$app/navigation";
import { page as route } from "$app/state";
import { sendDossierSearchEvent } from "#lib/shared/aarri.ts";
import { store } from "#lib/state/store.svelte.ts";
import MesPage from "../../../routes/mes-dossiers/+page.svelte";
import TousPage from "../../../routes/tous-les-dossiers/+page.svelte";
import { readDossiersQuery } from "./query.ts";
import { dossierId, makeDossier, stubListRequests } from "./testHelpers.ts";
import { forgetLastDossiersPages } from "./requests.svelte.ts";

const routeState: Pick<typeof route, "url"> = route;
const summaries = (
  [
    [1, "complet", ["44", "49"], "Owned"],
    [2, "lecture", ["49"], "Foreign nearby"],
    [3, "lecture", ["75"], "Foreign elsewhere"],
    [4, "lecture", null, "Missing department"],
    [5, "lecture", ["unknown"], "Unknown code"],
    [6, "complet", ["33", "85"], "Owned unfollowed"],
    [7, "complet", null, "Owned without department"],
  ] satisfies [number, "complet" | "lecture", string[] | null, string][]
).map(([id, access, departments, name]) =>
  makeDossier({ id: dossierId(id), access, departments, name }),
);

/**
 * Answers like the server: France entière lists every summary, the assigned scope the owned
 * ones (the followed scope only the first), each narrowed to the selected departments.
 */
function serverPage(params: URLSearchParams) {
  const { localisation, departementSelection: selection, departement } = readDossiersQuery(params);
  const scoped = summaries.filter(({ id, access }) =>
    params.get("scope") === "followed"
      ? id === 1
      : localisation === "france" || access !== "lecture",
  );
  const items = scoped.filter(({ departments }) =>
    selection === "custom"
      ? departments?.some((code) => departement.includes(code))
      : selection === "all",
  );
  return { items, total: items.length, scopeTotal: scoped.length };
}
const assignedDepartments = ["33", "44", "49", "85"];
const cards = () => screen.queryAllByTestId("card-dossier");

beforeEach(() => {
  vi.clearAllMocks();
  routeState.url = new URL("http://localhost/tous-les-dossiers");
  vi.mocked(goto).mockImplementation(async (url) => {
    routeState.url = new URL(url.toString(), routeState.url.toString());
  });
  stubListRequests(serverPage, {
    activites: [],
    assignedDepartments,
    instructeurs: [],
    unofficialDepartments: ["unknown"],
  });
});

afterEach(async () => {
  cleanup();
  forgetLastDossiersPages();
  store.dossierSummaries.clear();
  store.followRelations = undefined;
  vi.unstubAllGlobals();
  await page.viewport(1280, 720);
});

test.each([1280, 390])(
  "location radios and all/none/custom selection work at %ipx",
  async (width) => {
    await page.viewport(width, 900);
    render(TousPage);
    await screen.findByText("Owned");
    expect(cards()).toHaveLength(3);
    expect(screen.getByRole("link", { name: "Owned without department" })).toHaveAttribute(
      "href",
      "/dossier/7",
    );
    expect(screen.queryByRole("link", { name: "Foreign nearby" })).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Filtres" }));
    const dialog = screen.getByRole("dialog");
    const location = within(dialog).getByRole("group", { name: "Localisation" });
    const filters = within(location);
    expect(location.querySelector(".fr-icon-map-pin-2-line")).not.toBeNull();
    expect(filters.getByRole("radio", { name: "Mes territoires d'affectation" })).toBeChecked();
    expect(
      filters.getByRole("button", { name: "Tous les départements" }).getBoundingClientRect().top -
        filters.getByText("Mes territoires d'affectation").getBoundingClientRect().bottom,
    ).toBeGreaterThanOrEqual(8);
    await fireEvent.click(filters.getByRole("button", { name: "Tous les départements" }));
    expect(filters.getAllByRole("checkbox")).toHaveLength(4);
    expect(filters.getByRole("checkbox", { name: /49/u })).toBeChecked();
    await fireEvent.click(filters.getByRole("button", { name: "Aucun" }));
    await expect.poll(() => routeState.url.searchParams.get("departements")).toBe("none");
    await expect.poll(cards).toHaveLength(0);
    expect(filters.getByRole("button", { name: "Aucun département" })).toBeTruthy();
    await fireEvent.click(filters.getByRole("checkbox", { name: /49/u }));
    await expect.poll(() => routeState.url.searchParams.getAll("departement")).toEqual(["49"]);
    expect(routeState.url.searchParams.get("departements")).toBe("custom");
    await expect.poll(cards).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Owned" })).toHaveAttribute("href", "/dossier/1");
    await fireEvent.click(filters.getByRole("radio", { name: "France entière (lecture seule)" }));
    await expect.poll(() => routeState.url.searchParams.get("localisation")).toBe("france");
    expect(routeState.url.searchParams.has("departements")).toBe(false);
    expect(routeState.url.searchParams.has("departement")).toBe(false);
    await expect.poll(cards).toHaveLength(7);
    for (const dossier of summaries) {
      expect(screen.getByRole("link", { name: dossier.name! })).toHaveAttribute(
        "href",
        `/dossier/${dossier.id}?lecture=1`,
      );
    }
    expect(
      filters.getByRole("button", { name: "Tous les départements" }).getBoundingClientRect().top -
        filters.getByText("France entière (lecture seule)").getBoundingClientRect().bottom,
    ).toBeGreaterThanOrEqual(8);
    await fireEvent.click(filters.getByRole("button", { name: "Tous les départements" }));
    expect(filters.getByRole("checkbox", { name: /75.*Paris/u })).toBeTruthy();
    expect(filters.getByRole("checkbox", { name: /unknown/u })).toBeTruthy();
    await fireEvent.click(filters.getByRole("button", { name: "Aucun" }));
    await fireEvent.click(filters.getByRole("button", { name: "Tout" }));
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
    await expect.poll(cards).toHaveLength(7);
    await fireEvent.click(within(dialog).getByRole("button", { name: "Tout effacer" }));
    await expect.poll(() => routeState.url.search).toBe("");
    await expect.poll(cards).toHaveLength(3);
  },
);

test.each(["", "?localisation=france"])(
  "My dossiers always uses assigned scope with URL %s",
  async (search) => {
    routeState.url = new URL(`http://localhost/mes-dossiers${search}`);
    render(MesPage);
    await screen.findByText("Owned");
    expect(cards()).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Owned" })).toHaveAttribute("href", "/dossier/1");
    expect(screen.getByTestId("compteur-dossier").textContent).toContain("1 dossiers suivis");
    expect(screen.queryByText("France entière (lecture seule)")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Filtres" }));
    const filters = within(screen.getByRole("group", { name: "Localisation" }));
    expect(filters.queryAllByRole("radio")).toHaveLength(0);
    await fireEvent.click(filters.getByRole("button", { name: "Tous les départements" }));
    expect(filters.getAllByRole("checkbox")).toHaveLength(4);
    for (const code of ["33", "44", "49", "85"]) {
      expect(filters.getByRole("checkbox", { name: new RegExp(`^${code} `, "u") })).toBeChecked();
    }
    expect(filters.queryByRole("checkbox", { name: /75.*Paris/u })).toBeNull();
    expect(filters.queryByRole("checkbox", { name: /unknown/u })).toBeNull();
    await fireEvent.click(filters.getByRole("button", { name: "Aucun" }));
    await expect.poll(cards).toHaveLength(0);
    await fireEvent.click(filters.getByRole("checkbox", { name: /^33 /u }));
    await expect.poll(() => routeState.url.searchParams.getAll("departement")).toEqual(["33"]);
    expect(cards()).toHaveLength(0);
    await fireEvent.click(filters.getByRole("checkbox", { name: /^49 /u }));
    await expect.poll(cards).toHaveLength(1);
    expect(routeState.url.searchParams.has("localisation")).toBe(false);
    expect(routeState.url.searchParams.getAll("departement")).toEqual(["33", "49"]);
    expect(routeState.url.searchParams.get("departements")).toBe("custom");
    await fireEvent.click(screen.getByRole("button", { name: "Voir 1 résultat" }));
    await expect.poll(() => vi.mocked(sendDossierSearchEvent).mock.calls.length).toBe(1);
    expect(sendDossierSearchEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({
        resultCount: 1,
        filters: expect.objectContaining({
          localisation: "assigned",
          departementSelection: "custom",
        }),
      }),
    );
    routeState.url = new URL("http://localhost/mes-dossiers?localisation=france&departement=33");
    await expect.poll(cards).toHaveLength(0);
    routeState.url = new URL("http://localhost/mes-dossiers?localisation=france&departement=49");
    await expect.poll(cards).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Owned" })).toHaveAttribute("href", "/dossier/1");
  },
);
