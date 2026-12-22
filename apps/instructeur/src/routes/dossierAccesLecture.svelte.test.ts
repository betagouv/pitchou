import { afterEach, expect, test, vi } from "vitest";
import { render, screen, within } from "@testing-library/svelte";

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

// avoid fetching the espèces data files over HTTP from the dossier page
vi.mock(import("#lib/especes/activitesMethodesMoyensDePoursuite.ts"), () => ({
  loadActivitesMethodesMoyensDePoursuite: vi.fn().mockReturnValue(new Promise(() => {})),
  loadEspecesProtegeesList: vi.fn().mockReturnValue(new Promise(() => {})),
}));

import { store } from "#lib/state/store.svelte.ts";
import { RequestError } from "#lib/shared/http.ts";
import { getDossierFull } from "#lib/dossier/dossier.ts";
import PageDossier from "./dossier/[dossierId]/+page.svelte";
import { fakeDossierFull } from "./fakeDossier.ts";
import {
  dossierPageProps,
  resetDossierPageState,
  setupDossierPageState,
} from "./dossierPageTestSetup.ts";

import type { PitchouState } from "#lib/state/store.svelte.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

// Dossiers outside the instructeur's groups always receive `access: "lecture"`,
// even without `?lecture=1`. The page must display the restricted response.

const DOSSIER_ID = 123 as DossierId;
const DOSSIER_NAME = "Dossier d'un autre service";

afterEach(() => {
  resetDossierPageState();
  store.followRelations = undefined;
});

function setUpReadOnlyDossier() {
  store.identité = { email: "instructeur@example.com" } as PitchouState["identité"];
  store.capabilities = {
    recupérerDossierComplet: vi
      .fn()
      .mockResolvedValue(
        fakeDossierFull({ id: DOSSIER_ID, name: DOSSIER_NAME, access: "lecture" }),
      ),
  } as unknown as PitchouState["capabilities"];
}

test("a foreign dossier is displayed even when the URL does not ask for read-only", async () => {
  setUpReadOnlyDossier();

  // same call as the load of the dossier/[dossierId] route, without `?lecture=1`
  await getDossierFull(DOSSIER_ID, { readOnly: false });
  render(PageDossier, dossierPageProps(DOSSIER_ID));

  expect(screen.getByRole("heading", { level: 2, name: DOSSIER_NAME })).toBeTruthy();
  // the payload is narrowed, so the page says so, whatever the URL asked for
  expect(screen.getByText("Dossier en lecture seule")).toBeTruthy();
});

test("a foreign dossier never reaches the full dossiers cache", async () => {
  setUpReadOnlyDossier();

  await getDossierFull(DOSSIER_ID, { readOnly: false });

  expect(store.fullDossiers.has(DOSSIER_ID)).toBe(false);
  expect(store.readOnlyDossiers.has(DOSSIER_ID)).toBe(true);
});

test("a restricted reader can see a colleague's email without loading assignment candidates", async () => {
  setUpReadOnlyDossier();
  store.capabilities.getDossierAssignment = vi.fn();
  store.followRelations = new Map([["colleague@example.org", new Set([DOSSIER_ID])]]);
  await getDossierFull(DOSSIER_ID);
  render(PageDossier, dossierPageProps(DOSSIER_ID));

  expect(screen.queryByText("Sans instructeur-ice")).toBeNull();
  expect(screen.getByRole("button", { name: "Suivre ce dossier" })).toBeTruthy();
  screen.getByRole("button", { name: "Suivi par colleague" }).click();
  const dialog = within(await screen.findByRole("dialog", { name: "Suivi du dossier" }));
  expect(dialog.getByText("colleague@example.org")).toBeTruthy();
  expect(dialog.getAllByRole("button")).toEqual([dialog.getByRole("button", { name: "Fermer" })]);
  expect(store.capabilities.getDossierAssignment).not.toHaveBeenCalled();
});

test("switching to a restricted preview closes the assignment dialog", async () => {
  setupDossierPageState();
  store.capabilities.getDossierAssignment = async () => ({
    followers: [],
    groups: [],
    version: "1",
  });
  const dossier = fakeDossierFull({ id: DOSSIER_ID, access: "complet" });
  store.fullDossiers.set(DOSSIER_ID, dossier);
  store.readOnlyDossiers.set(DOSSIER_ID, dossier);
  const props = dossierPageProps(DOSSIER_ID);
  const { rerender } = render(PageDossier, props);
  screen.getByRole("button", { name: "Suivi par 0 personne" }).click();
  const dialog = { name: /Attribuer le dossier/u };
  expect(await screen.findByRole("dialog", dialog)).toBeTruthy();

  await rerender({ ...props, data: { ...props.data, readOnly: true } });
  expect(screen.queryByRole("dialog", dialog)).toBeNull();
  await rerender(props);
  expect(screen.queryByRole("dialog", dialog)).toBeNull();
});

test.each([false, true])(
  "read-only access never offers edit mode, lecture query=%s",
  async (readOnly) => {
    setUpReadOnlyDossier();
    store.capabilities.modifierDossier = vi.fn();
    await getDossierFull(DOSSIER_ID, { readOnly });
    render(PageDossier, {
      ...dossierPageProps(DOSSIER_ID),
      data: { ...dossierPageProps(DOSSIER_ID).data, readOnly },
    });
    expect(screen.queryByRole("button", { name: "Repasser en mode édition" })).toBeNull();
    expect(screen.getByText("Sans instructeur-ice")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Suivi par 0 personne" })).toBeNull();
    expect(screen.getByRole("button", { name: "Suivre ce dossier" })).toBeTruthy();
    expect(store.capabilities.modifierDossier).not.toHaveBeenCalled();
  },
);

test("reopening a read-only dossier clears cached details after an access refusal", async () => {
  setUpReadOnlyDossier();
  await getDossierFull(DOSSIER_ID);
  expect(store.readOnlyDossiers.has(DOSSIER_ID)).toBe(true);
  const denied = new RequestError(403, "Forbidden");
  vi.mocked(store.capabilities.recupérerDossierComplet!).mockRejectedValueOnce(denied);

  await expect(getDossierFull(DOSSIER_ID)).rejects.toBe(denied);
  expect(store.readOnlyDossiers.has(DOSSIER_ID)).toBe(false);
  expect(store.fullDossiers.has(DOSSIER_ID)).toBe(false);
});
