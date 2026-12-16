import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/svelte";
import { store } from "#lib/state/store.svelte.ts";
import { dossierId, makeDossier } from "#lib/components/ListDossiers/testHelpers.ts";
import StatsPage from "./+page.svelte";

afterEach(() => {
  cleanup();
  store.dossierSummaries.clear();
});

test("the stats count every dossier, even when the store holds a list page", async () => {
  const shownPage = makeDossier({ id: dossierId(1) });
  store.dossierSummaries.set(shownPage.id, shownPage);
  const stats = {
    total: 3,
    controle: 2,
    currentYear: 1,
    previousYear: 0,
    accompagnement: 1,
    recent: 1,
    recentNonScientific: 0,
  };
  render(StatsPage, { data: { stats, year: 2026, hideNav: true }, params: {} });
  await screen.findByText(/3 dossiers affichés/u);
  expect(store.dossierSummaries.size).toBe(1);
});
