import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/svelte";
import { store } from "#lib/state/store.svelte.ts";
import { loadDossiers } from "#lib/dossier/dossier.ts";
import { dossierId, makeDossier } from "#lib/components/ListDossiers/testHelpers.ts";
import StatsPage from "./+page.svelte";

vi.mock(import("#lib/dossier/dossier.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  loadDossiers: vi.fn(),
}));

afterEach(() => {
  cleanup();
  store.dossierSummaries.clear();
});

test("the stats count every dossier, even when the store holds a list page", async () => {
  const shownPage = makeDossier({ id: dossierId(1) });
  store.dossierSummaries.set(shownPage.id, shownPage);
  const all = [1, 2, 3].map((n) => makeDossier({ id: dossierId(n), name: `Projet ${n}` }));
  vi.mocked(loadDossiers).mockResolvedValue(new Map(all.map((dossier) => [dossier.id, dossier])));
  render(StatsPage);
  await screen.findByText(/3 dossiers affichés/u);
  expect(loadDossiers).toHaveBeenCalledOnce();
});
