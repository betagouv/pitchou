import { afterEach, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { store } from "#lib/state/store.svelte.ts";
import DossiersLocalisationFilter from "./DossiersLocalisationFilter.svelte";
import { readDossiersQuery } from "./query.ts";
import { dossierId, makeDossier } from "./testHelpers.ts";

afterEach(() => {
  cleanup();
  store.dossierSummaries.clear();
});

async function departementChoices(localisation: "assigned" | "france") {
  render(DossiersLocalisationFilter, {
    draft: readDossiersQuery(new URLSearchParams({ localisation })),
    assignedDepartmentCodes: ["33", "20"],
    unofficialDepartmentCodes: ["20"],
  });
  await fireEvent.click(screen.getByRole("button", { name: "Tous les départements" }));
  return screen
    .getAllByRole("checkbox")
    .map((checkbox) => checkbox.id.replace("filtre-departement-option-", ""));
}

test("France entière offers the official départements and the server's unofficial codes", async () => {
  // A loaded page never adds its own codes: the options cover every accessible dossier.
  const loaded = makeDossier({ id: dossierId(1), departments: ["unknown"] });
  store.dossierSummaries.set(loaded.id, loaded);
  const codes = await departementChoices("france");
  expect(codes).toContain("75");
  expect(codes).toContain("20");
  expect(codes).not.toContain("unknown");
});

test("the assigned territories only offer their own codes", async () => {
  expect(await departementChoices("assigned")).toEqual(["20", "33"]);
  expect(screen.getByRole("checkbox", { name: "20 — 20" })).toBeTruthy();
});
