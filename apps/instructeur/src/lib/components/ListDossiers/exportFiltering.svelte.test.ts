import { afterEach, expect, test, vi } from "vitest";
import { render, cleanup, screen } from "@testing-library/svelte";
import { page } from "vitest/browser";
import "@gouvfr/dsfr/dist/dsfr.css";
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

import { page as route } from "$app/state";
import { store } from "#lib/state/store.svelte.ts";
import MesPage from "../../../routes/mes-dossiers/+page.svelte";
import TousPage from "../../../routes/tous-les-dossiers/+page.svelte";
import { dossierId, makeDossier, stubListRequests } from "./testHelpers.ts";
import { forgetLastDossiersPages } from "./requests.svelte.ts";

afterEach(() => {
  cleanup();
  forgetLastDossiersPages();
  store.capabilities = {};
  store.dossierSummaries.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test.each([false, true])(
  "export count and query include all filtered pages, followed=%s",
  async (followedOnly) => {
    const exporterDossiers = vi.fn().mockResolvedValue(new Blob(["export"]));
    store.capabilities = { exporterDossiers };
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const routeState: Pick<typeof route, "url"> = route;
    routeState.url = new URL(
      `http://localhost/${followedOnly ? "mes-dossiers" : "tous-les-dossiers"}?enjeu=1&page=2&pageSize=10`,
    );
    const items = Array.from({ length: 10 }, (_, i) =>
      makeDossier({ id: dossierId(i + 11), name: `Projet ${i + 11}`, enjeu: true }),
    );
    stubListRequests(() => ({ items, total: 22, scopeTotal: 25 }));
    render(followedOnly ? MesPage : TousPage);
    await screen.findByText("Projet 11");
    expect(screen.getAllByTestId("card-dossier")).toHaveLength(10);
    await page.getByRole("button", { name: "Exporter les dossiers", exact: true }).click();
    await expect.element(page.getByText("22 dossiers", { exact: true })).toBeVisible();
    await expect
      .element(page.getByRole("dialog").getByText("À enjeu", { exact: true }))
      .toBeVisible();
    await page.getByRole("button", { name: "Télécharger l’export" }).click();
    expect(exporterDossiers).toHaveBeenCalledWith(
      followedOnly ? "followed" : "service",
      "ods",
      undefined,
      "enjeu=1&page=2",
    );
  },
);
