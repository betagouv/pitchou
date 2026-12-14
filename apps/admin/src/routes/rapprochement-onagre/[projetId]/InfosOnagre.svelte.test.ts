import "@gouvfr/dsfr/dist/dsfr.min.css";
import "../../../app.css";
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "@testing-library/svelte";
import InfosOnagre from "./InfosOnagre.svelte";

afterEach(() => cleanup());

const demande = {
  onagreDemandeId: "12",
  reference: "2015-00001-042-001",
  dateDepot: "2015-02-01",
  statut: "a_examiner" as const,
  dossierLie: null,
  decidePar: null,
  decideLe: null,
  infos: {
    porteur: "Association des oiseaux",
    communes: ["Ossès (64436)"],
    description: "Suivi scientifique",
  },
  especes: ["Milan royal – Milvus milvus"],
};

test("the popup shows the Onagre demande and closes back on its button", async () => {
  render(InfosOnagre, {
    demande,
    projet: { onagreProjetId: "100", nom: "Parc éolien", codeProjet: "P-100" },
  });
  const button = page.getByRole("button", { name: /Voir les infos Onagre/u });
  await button.click();
  const dialog = page.getByRole("dialog", { name: "Demande Onagre 2015-00001-042-001" });
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog.getByText("Parc éolien (n° 100)")).toBeVisible();
  await expect.element(dialog.getByText("Milan royal – Milvus milvus")).toBeVisible();
  await expect.element(dialog.getByText("Ossès (64436)")).toBeVisible();
  // Fields the bundle did not fill say so instead of staying blank.
  await expect.element(dialog.getByText("non renseigné").first()).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(button).toHaveFocus();
});
