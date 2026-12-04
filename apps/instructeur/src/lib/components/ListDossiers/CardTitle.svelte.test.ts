import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/svelte";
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
  const visible = screen.getByRole("link").querySelector<HTMLElement>("span")!;
  const lines =
    visible.offsetHeight / Number(getComputedStyle(visible).lineHeight.replace("px", ""));
  return { visible, lines: Math.round(lines) };
}

test("a long project name is cut in the middle so the demande number stays visible", () => {
  const name = "Exposition photo de cadavres d'oiseaux trouvés morts au bord des routes ".repeat(4);
  const { visible, lines } = renderCard(name.trim());
  expect(lines).toBe(2);
  expect(visible.textContent).toMatch(/^Exposition photo de .+ \(\.\.\.\) 004$/u);
  expect(screen.getByRole("link", { name: `${name.trim()} 004` })).toBeTruthy();
});

test("a name that fits on two lines is shown whole, followed by its number", () => {
  const { visible, lines } = renderCard("Babiaud");
  expect(lines).toBe(1);
  expect(visible.textContent).toBe("Babiaud 004");
});
