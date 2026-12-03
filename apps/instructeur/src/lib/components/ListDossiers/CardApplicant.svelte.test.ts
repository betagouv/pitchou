import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/svelte";
import CardDossier from "./CardDossier.svelte";
import type { DossierSummary } from "@pitchou/types/API_Pitchou.ts";
import { makeDossier } from "./testHelpers.ts";

afterEach(cleanup);

function renderCard(dossier: DossierSummary) {
  return render(CardDossier, {
    dossier,
    notificationViewed: true,
    dossierFollowedByCurrentInstructeur: false,
    currentInstructeurFollowsDossier: vi.fn(),
    currentInstructeurLeavesDossier: vi.fn(),
  });
}

const beneficiaire = {
  involvements: ["beneficiaire" as const],
  first_names: "Jeanne",
  last_name: "Martin",
  email: null,
  address: null,
  phone: null,
  role: null,
};

test("cards without a porteur de projet name the bénéficiaire instead", () => {
  const { container } = renderCard(makeDossier({ acteurs: [beneficiaire] }));
  expect(screen.getByText("Martin Jeanne").getAttribute("title")).toBe("Martin Jeanne");
  // The screen-reader label ends with a non-breaking space before the colon.
  expect(container.textContent).toMatch(/Bénéficiaire\s*:\s*Martin Jeanne/u);
  expect(container.textContent).not.toMatch(/Porteur de projet|Non renseigné/u);
});
