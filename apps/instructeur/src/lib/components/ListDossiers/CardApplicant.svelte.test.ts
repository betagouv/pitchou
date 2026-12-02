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
  expect(container.textContent).toContain("Bénéficiaire : Martin Jeanne");
  expect(container.textContent).not.toMatch(/Porteur de projet|Non renseigné/u);
});

test("cards keep the porteur de projet over the bénéficiaire", () => {
  const { container } = renderCard(
    makeDossier({
      porteur_de_projet: {
        type: "personne_morale",
        siret: "12345678900012",
        legal_name: "Association des marais",
      } as DossierSummary["porteur_de_projet"],
      acteurs: [beneficiaire],
    }),
  );
  expect(container.textContent).toContain("Porteur de projet : Association des marais");
  expect(container.textContent).not.toMatch(/Bénéficiaire|Martin Jeanne/u);
});
