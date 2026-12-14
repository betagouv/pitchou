import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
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
  sendEvenement: vi.fn(),
  sendDossierSearchEvent: vi.fn(),
}));
import MesPage from "../../../routes/mes-dossiers/+page.svelte";
import { store } from "#lib/state/store.svelte.ts";
import { dossierId, makeDossier, makeNotification, makeServerPage } from "./testHelpers.ts";
import { forgetLastDossiersPages } from "./requests.svelte.ts";

const email = "test@example.fr";
let followed: boolean;
let dueDate: Date | null;
let fetcher: ReturnType<typeof vi.fn>;
/** Page requests wait for it when set */
let pageGate: Promise<void> | undefined;
const wait = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
let legacy = vi.fn<() => Promise<never>>();
beforeEach(() => {
  pageGate = undefined;
  followed = true;
  dueDate = new Date("2026-12-12T00:00:00Z");
  store.identité = { email, groupesInstructeurs: [], estAdmin: false };
  legacy = vi
    .fn<() => Promise<never>>()
    .mockRejectedValue(new Error("Must not fetch full collections"));
  const assignment = { followers: [{ email, followsDossier: true }], groups: [] };
  store.capabilities = {
    listerDossiers: legacy,
    listerNotifications: legacy,
    listFollowRelations: legacy,
    updateFollowRelation: vi.fn().mockImplementation(async () => {
      followed = false;
    }),
    getDossierAssignment: vi.fn().mockResolvedValue(assignment),
    updateDossierFollowers: vi.fn().mockImplementation(async () => {
      followed = false;
    }),
    modifierDossier: vi.fn().mockImplementation(async (_id, update) => {
      dueDate = update.next_due_date;
    }),
  };
  fetcher = vi.fn(async (url: string) => {
    if (url.startsWith("/dossiers/page")) await pageGate;
    return Response.json(
      url.startsWith("/dossiers/options")
        ? { activites: [], assignedDepartments: ["75"], instructeurs: followed ? [email] : [] }
        : makeServerPage({
            items: followed
              ? [makeDossier({ name: "Followed project", next_due_date: dueDate })]
              : [],
            total: followed ? 1 : 0,
            scopeTotal: followed ? 1 : 0,
            followRelations: followed ? [[email, [dossierId(1)]]] : [],
            notifications: followed
              ? [
                  {
                    ...makeNotification({
                      viewed: false,
                      new_follow: { revision: "1", detected_at: new Date() },
                    }),
                    dossier: dossierId(1),
                  },
                ]
              : [],
          }),
    );
  });
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => {
  cleanup();
  forgetLastDossiersPages();
  store.capabilities = {};
  store.identité = undefined;
  store.followRelations = undefined;
  store.notificationByDossier.clear();
  store.dossierSummaries.clear();
  vi.unstubAllGlobals();
});
async function openAction(name: string) {
  await fireEvent.click(screen.getByRole("button", { name: /Plus d’actions/u }));
  await fireEvent.click(screen.getByRole("menuitem", { name }));
}

test("publishes page badges and reloads membership/options after unfollowing without global loaders", async () => {
  render(MesPage);
  await screen.findByText("Followed project");
  expect(screen.getByText("Nouveau suivi")).toBeTruthy();
  expect(screen.getByTestId("card-dossier")).toHaveClass("unread");
  await fireEvent.click(screen.getByRole("button", { name: "Ne plus suivre" }));
  await screen.findByText(/Vous ne suivez aucun dossier/u);
  expect(screen.queryByTestId("card-dossier")).toBeNull();
  expect(fetcher.mock.calls.filter(([url]) => url.startsWith("/dossiers/options"))).toHaveLength(2);
  expect(store.capabilities.updateFollowRelation).toHaveBeenCalledWith(
    "laisser",
    email,
    dossierId(1),
  );
  expect(legacy).not.toHaveBeenCalled();
});

test("unfollowing a dossier that leaves the list moves the focus to the results", async () => {
  render(MesPage);
  await screen.findByText("Followed project");
  const star = screen.getByRole("button", { name: "Ne plus suivre" });
  star.focus();
  await fireEvent.click(star);
  await screen.findByText(/Vous ne suivez aucun dossier/u);
  const results = screen.getByRole("region", { name: "Liste des dossiers" });
  await expect.poll(() => document.activeElement).toBe(results);
});

test("a follow change clicked without focusing the star leaves the focus alone", async () => {
  // Safari and Firefox on macOS do not focus a button clicked with the mouse.
  render(MesPage);
  await screen.findByText("Followed project");
  (document.activeElement as HTMLElement | null)?.blur();
  await fireEvent.click(screen.getByRole("button", { name: "Ne plus suivre" }));
  await screen.findByText(/Vous ne suivez aucun dossier/u);
  // Leaves the follow change time to move the focus, as it did when the star had none.
  await new Promise(requestAnimationFrame);
  expect(document.activeElement).toBe(document.body);
});

test("assignment save invalidates the server page and filter choices without full notifications", async () => {
  render(MesPage);
  await screen.findByText("Followed project");
  await openAction("Attribuer le dossier");
  const remove = await screen.findByRole("button", {
    name: `Retirer ${email} des personnes qui suivent le dossier`,
  });
  await fireEvent.click(remove);
  await fireEvent.click(screen.getByRole("button", { name: "Attribuer le dossier" }));
  await screen.findByText(/Vous ne suivez aucun dossier/u);
  expect(store.capabilities.updateDossierFollowers).toHaveBeenCalledWith(dossierId(1), []);
  expect(fetcher.mock.calls.filter(([url]) => url.startsWith("/dossiers/options"))).toHaveLength(2);
  expect(legacy).not.toHaveBeenCalled();
});

test("due-date editor starts from the current page and refreshes after a successful save", async () => {
  render(MesPage);
  await screen.findByText("Followed project");
  await openAction("Modifier la date de la prochaine échéance");
  const input = screen.getByRole("textbox", { name: "Date de la prochaine échéance" });
  expect(input).toHaveValue("12/12/2026");
  await fireEvent.input(input, { target: { value: "31/12/2026" } });
  await fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
  await expect
    .poll(() => fetcher.mock.calls.filter(([url]) => url.startsWith("/dossiers/page")).length)
    .toBe(2);
  expect(dueDate?.getDate()).toBe(31);
  expect(store.dossierSummaries.get(dossierId(1))?.next_due_date?.getDate()).toBe(31);
  expect(legacy).not.toHaveBeenCalled();
});

test("closing the due-date editor without saving keeps the page and returns the focus", async () => {
  render(MesPage);
  await screen.findByText("Followed project");
  await openAction("Modifier la date de la prochaine échéance");
  await fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
  await expect.poll(() => screen.queryByRole("dialog")).toBeNull();
  await expect
    .poll(() => document.activeElement)
    .toBe(screen.getByRole("button", { name: /Plus d’actions/u }));
  await wait(100);
  expect(fetcher.mock.calls.filter(([url]) => url.startsWith("/dossiers/page"))).toHaveLength(1);
  expect(store.capabilities.modifierDossier).not.toHaveBeenCalled();
});

test("a failed unfollow is reported on its card, and an unfollow waits for the reloaded list", async () => {
  render(MesPage);
  await screen.findByText("Followed project");
  vi.mocked(store.capabilities.updateFollowRelation!).mockRejectedValueOnce(new Error("Refusé"));
  const star = screen.getByRole("button", { name: "Ne plus suivre" });
  await fireEvent.click(star);
  await screen.findByText("Le suivi du dossier n’a pas pu être arrêté. Veuillez réessayer.");
  expect(screen.getByText("Followed project")).toBeTruthy();

  const reload = Promise.withResolvers<void>();
  pageGate = reload.promise;
  await fireEvent.click(star);
  await expect.poll(() => store.capabilities.updateFollowRelation).toHaveBeenCalledTimes(2);
  await wait(50);
  expect(star).toHaveAttribute("aria-disabled", "true");
  reload.resolve();
  await screen.findByText(/Vous ne suivez aucun dossier/u);
});
