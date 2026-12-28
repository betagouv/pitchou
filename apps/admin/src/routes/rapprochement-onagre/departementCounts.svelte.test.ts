import "@gouvfr/dsfr/dist/dsfr.min.css";
import "../../app.css";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "@testing-library/svelte";
import type { ComponentProps } from "svelte";
import Page from "./+page.svelte";

afterEach(() => cleanup());

const projet = (onagreProjetId: string, statut: string, departements: string[]) => ({
  onagreProjetId,
  nom: `Projet ${onagreProjetId}`,
  demandes: 1,
  statut,
  departements,
});

test("the departement counts follow the open tab and match the listed projects", async () => {
  const data = {
    projets: [
      projet("1", "a_examiner", ["13", "83"]),
      projet("2", "a_examiner", ["83"]),
      projet("3", "liee", ["83"]),
    ],
  };
  render(Page, { data } as unknown as ComponentProps<typeof Page>);
  const departement = page.getByRole("combobox", { name: /Département/u });
  const option = (name: string) => page.getByRole("option", { name, exact: true });

  await departement.click();
  await expect.element(option("13 - Bouches-du-Rhône (1)")).toBeInTheDocument();
  await expect.element(option("34 - Hérault (0)")).toBeInTheDocument();
  await option("83 - Var (2)").click();
  // The header row comes with the two projects.
  await expect.poll(() => page.getByRole("row").elements().length).toBe(3);

  await page.getByRole("button", { name: /^Tous/u }).click();
  await departement.click();
  await expect.element(option("83 - Var (3)")).toBeInTheDocument();
});
