import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";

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
import TousPage from "../../../routes/tous-les-dossiers/+page.svelte";
import { store } from "#lib/state/store.svelte.ts";
import { makeDossier, makeNotification, makeServerPage } from "./testHelpers.ts";
import { forgetLastDossiersPages } from "./requests.svelte.ts";

const state: Pick<typeof route, "url"> = route;
const origin = "http://localhost/tous-les-dossiers";
const options = { activites: [], assignedDepartments: [], instructeurs: [] };
/** Status of the next page responses, which wait for `gate` when it is set */
let status: number;
let statusText: string;
let gate: Promise<void> | undefined;

beforeEach(() => {
  status = 200;
  statusText = "";
  gate = undefined;
  state.url = new URL(origin);
  store.capabilities = { exporterDossiers: vi.fn() };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (!url.startsWith("/dossiers/page")) return Response.json(options);
      await gate;
      if (status !== 200) return new Response("Error", { status, statusText });
      const dossier = makeDossier({ name: "Shown" });
      return Response.json(
        makeServerPage({
          items: [dossier],
          total: 1,
          scopeTotal: 1,
          followRelations: [["reader@example.fr", [dossier.id]]],
          notifications: [{ ...makeNotification(), dossier: dossier.id }],
        }),
      );
    }),
  );
});
afterEach(() => {
  cleanup();
  forgetLastDossiersPages();
  store.capabilities = {};
  store.dossierSummaries.clear();
  store.recentSearches = undefined;
  store.followRelations = undefined;
  store.notificationByDossier.clear();
  vi.unstubAllGlobals();
});

async function failRefresh(withStatus: number) {
  render(TousPage);
  await screen.findByText("Shown");
  status = withStatus;
  state.url = new URL(`${origin}?q=nouveau`);
  return screen.findByRole("alert");
}

test("a failed refresh leaves search, filters and sort usable, but not the export", async () => {
  const alert = await failRefresh(503);
  expect(alert).toHaveClass("fr-alert", "fr-alert--error", "fr-alert--sm");
  expect(screen.getByText("Shown")).toBeTruthy();
  expect(screen.getByRole("searchbox")).not.toBeDisabled();
  expect(screen.getByRole("button", { name: "Filtres" })).not.toBeDisabled();
  expect(screen.getByRole("button", { name: /^Tri :/u })).not.toBeDisabled();
  expect(screen.getByRole("button", { name: "Exporter les dossiers" })).toBeDisabled();
});

test.each([401, 403])(
  "a %i offers to sign in again, on a first load and on a refresh",
  async (code) => {
    status = code;
    render(TousPage);
    await screen.findByRole("alert");
    expect(screen.getByRole("link", { name: "Se reconnecter" })).toHaveAttribute(
      "href",
      "/auth/login",
    );
    cleanup();
    status = 200;
    await failRefresh(code);
    expect(screen.getByRole("link", { name: "Se reconnecter" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Votre lien de connexion n’est plus");
    expect(screen.queryByText("Shown")).toBeNull();
    expect(screen.getByRole("searchbox")).toBeDisabled();
    expect(store.dossierSummaries.size).toBe(0);
    expect(store.followRelations?.size ?? 0).toBe(0);
    expect(store.notificationByDossier.size).toBe(0);
    status = 200;
    await fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    await screen.findByText("Shown");
    expect(screen.getByRole("searchbox")).not.toBeDisabled();
  },
);

test("a denial hides open suggestions without deleting the user's searches", async () => {
  store.recentSearches = ["Prairie"];
  render(TousPage);
  await screen.findByText("Shown");
  screen.getByRole("searchbox").focus();
  await screen.findByRole("option", { name: "Prairie" });
  status = 403;
  state.url = new URL(`${origin}?q=nouveau`);
  await screen.findByRole("alert");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(store.recentSearches).toEqual(["Prairie"]);
});

test("other failures do not offer to sign in again", async () => {
  status = 500;
  render(TousPage);
  await screen.findByRole("alert");
  expect(screen.queryByRole("link", { name: "Se reconnecter" })).toBeNull();
  cleanup();
  status = 200;
  await failRefresh(503);
  expect(screen.queryByRole("link", { name: "Se reconnecter" })).toBeNull();
});

test("a failure is told apart by its status, not by its status text", async () => {
  status = 502;
  statusText = "Upstream answered 401";
  render(TousPage);
  await screen.findByRole("alert");
  expect(screen.queryByRole("link", { name: "Se reconnecter" })).toBeNull();
});

test("a refresh the server rejects offers to reset the filters rather than to retry", async () => {
  const alert = await failRefresh(400);
  expect(alert.textContent).toContain(
    "Le lien de cette page contient des filtres non valides. Les résultats précédents restent affichés.",
  );
  expect(screen.queryByRole("button", { name: "Réessayer" })).toBeNull();
  expect(screen.getByRole("button", { name: "Réinitialiser les filtres" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Se reconnecter" })).toBeNull();
});

const counterStatus = () => within(screen.getByTestId("compteur-dossier")).queryByRole("status");

async function failFirstLoad() {
  status = 503;
  render(TousPage);
  return screen.findByRole("alert");
}

test.each([
  ["a first load", failFirstLoad, "Chargement des dossiers…"],
  ["a refresh", () => failRefresh(503), "Actualisation des dossiers…"],
])("« Réessayer » after %s keeps the focus until the list arrives", async (_, fail, pending) => {
  await fail();
  status = 503;
  const retry = screen.getByRole("button", { name: "Réessayer" });
  retry.focus();
  const held = Promise.withResolvers<void>();
  gate = held.promise;
  await fireEvent.click(retry);
  await expect.poll(() => retry.getAttribute("aria-disabled")).toBe("true");
  expect(retry).toHaveFocus();
  expect(counterStatus()?.textContent).toBe(pending);
  held.resolve();
  await expect.poll(() => retry.getAttribute("aria-disabled")).toBe("false");
  expect(retry).toHaveFocus();
  expect(counterStatus()).toBeNull();

  status = 200;
  await fireEvent.click(retry);
  await expect.poll(() => screen.queryByRole("alert")).toBeNull();
  const results = screen.getByRole("region", { name: /^(Liste|Résultats de recherche)/u });
  await expect.poll(() => document.activeElement).toBe(results);
});
