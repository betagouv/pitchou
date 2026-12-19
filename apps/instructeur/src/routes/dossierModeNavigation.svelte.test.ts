import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterNavigate, goto, replaceState } from "$app/navigation";
import { page as kitPage } from "$app/state";

vi.mock("$app/state", () => ({ page: { state: {} } }));
vi.mock(import("./dossier/[dossierId]/Dossier/DossierInstruction/projet.ts"), () => ({
  fetchDossierWorkspace: async () => ({ dossiers: [] }),
}));

vi.mock("$app/env/public", () => ({ PUBLIC_PITCHOU_ENV: "" }));

vi.mock(import("$app/navigation"), () => ({
  afterNavigate: vi.fn(),
  goto: vi.fn(),
  pushState: vi.fn(),
  replaceState: vi.fn(),
}));

vi.mock(import("#lib/shared/aarri.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  sendEvenement: vi.fn(),
}));

// Avoid fetching the espèces data files over HTTP from the dossier page.
vi.mock(import("#lib/especes/activitesMethodesMoyensDePoursuite.ts"), () => ({
  loadActivitesMethodesMoyensDePoursuite: vi.fn().mockReturnValue(new Promise(() => {})),
  loadEspecesProtegeesList: vi.fn().mockReturnValue(new Promise(() => {})),
}));

import { store } from "#lib/state/store.svelte.ts";
import { getDossierFull, updateDossier } from "#lib/dossier/dossier.ts";
import type { DossierFull } from "@pitchou/types/API_Pitchou.ts";
import PageDossier from "./dossier/[dossierId]/+page.svelte";
import { fakeDossierFull } from "./fakeDossier.ts";
import {
  dossierPageProps as pageProps,
  resetDossierPageState,
  setupDossierPageState,
} from "./dossierPageTestSetup.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

const FIRST = 1 as DossierId;
const initialUrl = location.href;

test("the first read-only preview is cached when an autosave overlaps its fetch", async () => {
  const full = fakeDossierFull({ id: FIRST, latestCommentaire: "Internal comment" });
  const preview = fakeDossierFull({ id: FIRST, latestCommentaire: null });
  const response = Promise.withResolvers<DossierFull>();
  const fetch = vi.fn(() => response.promise);
  store.fullDossiers.set(FIRST, full);
  store.capabilities.recupérerDossierComplet = fetch;
  const loading = getDossierFull(FIRST, { readOnly: true });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith(FIRST, true));
  await updateDossier(full, { onagre_demande_identifier: "2026-01" });
  const summary = store.dossierSummaries.get(FIRST);
  response.resolve(preview);
  await loading;

  const props = pageProps(FIRST);
  render(PageDossier, { ...props, data: { ...props.data, readOnly: true } });
  await tick();
  expect(store.readOnlyDossiers.get(FIRST)).toBe(preview);
  expect(screen.getByRole("button", { name: "Repasser en mode édition" })).toBeTruthy();
  expect(screen.queryByText("Internal comment")).toBeNull();
  expect(store.fullDossiers.get(FIRST)).toMatchObject({
    onagre_demande_identifier: "2026-01",
    latestCommentaire: "Internal comment",
  });
  expect(store.dossierSummaries.get(FIRST)).toBe(summary);
});

test("leaving an owner's preview waits for full data before showing editable fields", async () => {
  const preview = fakeDossierFull({ id: FIRST, latestCommentaire: null });
  const full = fakeDossierFull({ id: FIRST, latestCommentaire: "Internal comment" });
  const response = Promise.withResolvers<DossierFull>();
  const fetch = vi.fn(() => response.promise);
  store.readOnlyDossiers.set(FIRST, preview);
  store.capabilities.recupérerDossierComplet = fetch;
  const loading = getDossierFull(FIRST);
  const { container } = render(PageDossier, pageProps(FIRST));
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  expect(container.querySelector("#enjeu")).toBeNull();
  expect(store.fullDossiers.has(FIRST)).toBe(false);
  response.resolve(full);
  const loaded = await loading;
  await tick();
  expect(loaded.latestCommentaire).toBe("Internal comment");
  expect(container.querySelector("#enjeu")).not.toBeNull();
  await updateDossier(loaded, { enjeu: true });
  expect(store.fullDossiers.get(FIRST)?.latestCommentaire).toBe("Internal comment");
  expect(store.readOnlyDossiers.get(FIRST)).toBe(preview);
});

beforeEach(() => {
  history.replaceState({}, "", initialUrl);
  vi.mocked(afterNavigate).mockClear();
  vi.mocked(goto).mockClear();
  vi.mocked(replaceState).mockClear();
  kitPage.state = {};
  setupDossierPageState();
});

afterEach(() => {
  resetDossierPageState();
  store.followRelations?.clear();
  history.replaceState({}, "", initialUrl);
});

function navigateFrom(path?: string) {
  const callback = vi.mocked(afterNavigate).mock.calls[0][0];
  callback({ from: path ? { url: new URL(path, location.origin) } : null } as Parameters<
    typeof callback
  >[0]);
}

test("normal entry preserves an explicit tab while both mode switches reset Instruction and replace history", async () => {
  history.replaceState({}, "", `${location.pathname}?tab=avis`);
  const dossier = fakeDossierFull({ id: FIRST, access: "complet" });
  store.fullDossiers.set(FIRST, dossier);
  store.readOnlyDossiers.set(FIRST, dossier);
  const { rerender } = render(PageDossier, pageProps(FIRST));
  navigateFrom("/tous-les-dossiers?recherche=carriere");
  await tick();
  expect(screen.getByRole("tab", { name: "Avis d’experts" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  screen.getByRole("button", { name: /Plus d’actions/u }).click();
  await tick();
  expect(screen.queryByRole("menuitem", { name: /échéance/u })).toBeNull();
  expect(screen.queryByRole("menuitem", { name: /Partager.*lecture seule/u })).toBeNull();
  screen.getByRole("menuitem", { name: "Voir le dossier en lecture seule" }).click();
  await tick();
  const [readUrl, options] = vi.mocked(goto).mock.lastCall!;
  expect((readUrl as URL).search).toBe("?lecture=1");
  expect(options).toMatchObject({
    replace: true,
    state: { dossierReturnPath: "/tous-les-dossiers?recherche=carriere" },
  });
  expect(screen.getByRole("tab", { name: "Instruction" })).toHaveAttribute("aria-selected", "true");

  history.replaceState({}, "", `${location.pathname}?lecture=1&tab=avis`);
  await rerender({ ...pageProps(FIRST), data: { ...pageProps(FIRST).data, readOnly: true } });
  navigateFrom("/dossier/1?tab=avis");
  screen.getByRole("button", { name: "Repasser en mode édition" }).click();
  await tick();
  const [editUrl, editOptions] = vi.mocked(goto).mock.lastCall!;
  expect((editUrl as URL).search).toBe("");
  expect(editOptions).toMatchObject({ replace: true });

  screen.getByRole("button", { name: "Fermer le dossier" }).click();
  expect(goto).toHaveBeenLastCalledWith("/tous-les-dossiers?recherche=carriere", {
    replace: true,
  });
});

test.each([true, false])(
  "direct visits close to the appropriate list, following=%s",
  async (following) => {
    store.fullDossiers.set(FIRST, fakeDossierFull({ id: FIRST }));
    if (following) store.followRelations?.set("instructeur@example.com", new Set([FIRST]));
    render(PageDossier, pageProps(FIRST));
    navigateFrom();
    await tick();
    screen.getByRole("button", { name: "Fermer le dossier" }).click();
    expect(goto).toHaveBeenCalledWith(following ? "/mes-dossiers" : "/tous-les-dossiers", {
      replace: true,
    });
  },
);

test("a reload retains the original list saved in history state", async () => {
  kitPage.state = { dossierReturnPath: "/mes-dossiers?recherche=test" };
  store.fullDossiers.set(FIRST, fakeDossierFull({ id: FIRST }));
  render(PageDossier, pageProps(FIRST));
  navigateFrom();
  await tick();
  screen.getByRole("button", { name: "Fermer le dossier" }).click();
  expect(goto).toHaveBeenCalledWith("/mes-dossiers?recherche=test", { replace: true });
});

test("initial navigation tolerates a source without a URL", async () => {
  store.fullDossiers.set(FIRST, fakeDossierFull({ id: FIRST }));
  render(PageDossier, pageProps(FIRST));
  const callback = vi.mocked(afterNavigate).mock.calls[0][0];
  expect(() =>
    callback({ from: { url: null } } as unknown as Parameters<typeof callback>[0]),
  ).not.toThrow();
  await tick();
  screen.getByRole("button", { name: "Fermer le dossier" }).click();
  expect(goto).toHaveBeenCalledWith("/tous-les-dossiers", { replace: true });
});
