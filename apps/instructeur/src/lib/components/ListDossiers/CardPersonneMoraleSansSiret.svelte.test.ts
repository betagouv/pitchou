import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/svelte";
import CardDossier from "./CardDossier.svelte";
import { makeDossier } from "./testHelpers.ts";
const dossier = makeDossier({ name: "Projet des marais" });
const cardProps = () => ({
  notificationViewed: true,
  dossierFollowedByCurrentInstructeur: false,
  currentInstructeurFollowsDossier: vi.fn(),
  currentInstructeurLeavesDossier: vi.fn(),
});
afterEach(cleanup);

test.each([false, true])(
  "personne morale sans SIRET names remain visible in readOnly=%s lists",
  (readOnly) => {
    render(CardDossier, {
      ...cardProps(),
      readOnly,
      dossier: {
        ...dossier,
        porteur_de_projet: {
          type: "personne_morale_sans_siret" as const,
          name: "Syndicat des marais",
          address: null,
          siren: null,
        },
      },
    });
    expect(screen.getByText("Syndicat des marais")).toBeTruthy();
    expect(screen.queryByText(/vérifi/u)).toBeNull();
  },
);
