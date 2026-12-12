import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import "@gouvfr/dsfr/dist/dsfr.min.css";
import "@gouvfr/dsfr/dist/utility/utility.min.css";
import "../../../app.css";
import CardDossier from "./CardDossier.svelte";
import { makeDossier } from "./testHelpers.ts";

afterEach(cleanup);

function renderCard(name: string) {
  render(CardDossier, {
    dossier: makeDossier({
      name: `${name} 004`,
      source: "onagre",
      onagre_demande_identifier: "2026-00017-011-004",
    }),
    notificationViewed: true,
    dossierFollowedByCurrentInstructeur: false,
    currentInstructeurFollowsDossier: vi.fn(),
    currentInstructeurLeavesDossier: vi.fn(),
  });
  const link = screen.getByRole("link");
  const [shownName, rank] = link.querySelectorAll<HTMLElement>("span");
  const lineHeight = Number(getComputedStyle(shownName).lineHeight.replace("px", ""));
  return { link, shownName, rank, lines: Math.round(shownName.offsetHeight / lineHeight) };
}

test("a long project name is clamped to two lines and keeps its demande number visible", () => {
  const name = "Exposition photo de cadavres d'oiseaux trouvés morts au bord des routes "
    .repeat(4)
    .trim();
  const { link, shownName, rank, lines } = renderCard(name);
  expect(lines).toBe(2);
  expect(shownName.scrollHeight).toBeGreaterThan(shownName.clientHeight);
  expect(shownName.textContent).toBe(name);
  expect(rank.textContent?.trim()).toBe("004");
  const [box, rankBox] = [link.getBoundingClientRect(), rank.getBoundingClientRect()];
  expect(rankBox.width).toBeGreaterThan(0);
  expect(rankBox.right).toBeLessThanOrEqual(box.right + 0.5);
  expect(rankBox.bottom).toBeCloseTo(shownName.getBoundingClientRect().bottom, 0);
  expect(screen.getByRole("link", { name: `${name} 004` })).toBe(link);
});

test("a name that fits on one line is shown whole, followed by its number", () => {
  const { link, lines } = renderCard("Babiaud");
  expect(lines).toBe(1);
  expect(link.textContent).toBe("Babiaud 004");
  expect(screen.getByRole("link", { name: "Babiaud 004" })).toBe(link);
});

test("a failed follow is reported below the title, which keeps its place and width", async () => {
  render(CardDossier, {
    dossier: makeDossier({ name: "Babiaud" }),
    notificationViewed: true,
    dossierFollowedByCurrentInstructeur: false,
    currentInstructeurFollowsDossier: vi.fn().mockRejectedValue(new Error("Refusé")),
    currentInstructeurLeavesDossier: vi.fn(),
  });
  const title = screen.getByRole("heading", { level: 4 });
  const before = title.getBoundingClientRect();
  await fireEvent.click(screen.getByRole("button", { name: "Suivre" }));
  const alert = await screen.findByRole("alert");
  const after = title.getBoundingClientRect();
  expect(after.width).toBeCloseTo(before.width, 0);
  expect(after.left).toBeCloseTo(before.left, 0);
  expect(alert.getBoundingClientRect().top).toBeGreaterThanOrEqual(after.bottom);
});
