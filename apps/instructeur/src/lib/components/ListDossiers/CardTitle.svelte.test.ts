import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import "@gouvfr/dsfr/dist/dsfr.min.css";
import "@gouvfr/dsfr/dist/utility/utility.min.css";
import "../../../app.css";
import CardDossier from "./CardDossier.svelte";
import { makeDossier } from "./testHelpers.ts";

afterEach(cleanup);

const LONG_NAME = "Exposition photo de cadavres d'oiseaux trouvés morts au bord des routes "
  .repeat(4)
  .trim();

function cardProps(name: string, notificationViewed = true) {
  return {
    dossier: makeDossier({
      name: `${name} 004`,
      source: "onagre",
      onagre_demande_identifier: "2026-00017-011-004",
    }),
    notificationViewed,
    dossierFollowedByCurrentInstructeur: false,
    currentInstructeurFollowsDossier: vi.fn(),
    currentInstructeurLeavesDossier: vi.fn(),
  };
}

function renderCard(name: string, width = 1200) {
  const container = document.createElement("div");
  document.body.append(container);
  container.style.width = `${width}px`;
  const view = render(CardDossier, { target: container, props: cardProps(name) });
  return { ...view, container, link: screen.getByRole("link") };
}

const shownText = (link: HTMLElement) => link.textContent.trim();

function lineCount(link: HTMLElement) {
  const text = link.querySelector("span")!;
  return Math.round(
    text.offsetHeight / Number(getComputedStyle(text).lineHeight.replace("px", "")),
  );
}

/** Horizontal space between the last character of the name and the number, when on one line. */
function gapBeforeNumber(link: HTMLElement) {
  const text = link.querySelector("span")!.firstChild as Text;
  const rect = (start: number, end: number) => {
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, end);
    return range.getBoundingClientRect();
  };
  const end = text.length;
  const [last, number] = [rect(end - 5, end - 4), rect(end - 3, end)];
  expect(number.top).toBeCloseTo(last.top, 0);
  return number.left - last.right;
}

test("a long project name is cut on two lines, right before its demande number", () => {
  const { link } = renderCard(LONG_NAME, 400);
  expect(shownText(link)).toMatch(/\S \(\.\.\.\)\u00A0004$/u);
  expect(lineCount(link)).toBe(2);
  expect(gapBeforeNumber(link)).toBeLessThan(8);
  expect(LONG_NAME.startsWith(shownText(link).replace(/ \(\.\.\.\)\u00A0004$/u, ""))).toBe(true);
  expect(screen.getByRole("link", { name: `${LONG_NAME} 004` })).toBe(link);
  expect(link.title).toBe(`${LONG_NAME} 004`);
});

test("a name that fits is shown whole, followed by its number", () => {
  const { link } = renderCard("50 - travaux sur haies");
  expect(shownText(link)).toBe("50 - travaux sur haies 004");
  expect(gapBeforeNumber(link)).toBeLessThan(8);
  expect(screen.getByRole("link", { name: "50 - travaux sur haies 004" })).toBe(link);
});

test("the title is cut again when the card is resized", async () => {
  const name = "Effarouchement_grues cendrées en Camargue_2026-2027 et ses alentours";
  const { link, container } = renderCard(name, 1600);
  await vi.waitFor(() => expect(shownText(link)).toBe(`${name} 004`));
  container.style.width = "260px";
  await vi.waitFor(() => expect(shownText(link)).toContain("(...)\u00A0004"));
  expect(lineCount(link)).toBe(2);
  container.style.width = "1600px";
  await vi.waitFor(() => expect(shownText(link)).toBe(`${name} 004`));
});

test("the title still fits on two lines once the card becomes unread, in bold", async () => {
  // Several widths are tried because only some leave too little room for the bold text.
  for (let width = 300; width < 360; width += 4) {
    const { link, rerender, container, unmount } = renderCard(LONG_NAME, width);
    expect(shownText(link)).toContain("(...)");
    await rerender(cardProps(LONG_NAME, false));
    expect(getComputedStyle(link.querySelector("span")!).fontWeight).toBe("700");
    expect(container.clientWidth).toBe(width);
    expect(lineCount(link)).toBe(2);
    unmount();
  }
});

test("a renamed dossier shows its new name", async () => {
  const { link, rerender } = renderCard("Babiaud");
  await rerender(cardProps("Camargue"));
  expect(shownText(link)).toBe("Camargue 004");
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
