import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { SvelteSet } from "svelte/reactivity";
import { afterEach, expect, test } from "vitest";
import InstructionGroups from "./InstructionGroups.svelte";

afterEach(cleanup);

test("the first unsaved group can be removed when the dossier started with no group", async () => {
  const selected = new SvelteSet<string>();
  render(InstructionGroups, {
    id: "groups",
    groups: [{ id: "bzh", name: "Bretagne", departments: ["35"], assigned: false }],
    selected,
    saving: false,
  });
  await fireEvent.click(screen.getByRole("combobox"));
  await fireEvent.click(screen.getByRole("option", { name: /Bretagne/u }));
  expect(selected.has("bzh")).toBe(true);
  await fireEvent.click(screen.getByRole("button", { name: "Retirer Bretagne" }));
  expect(selected.size).toBe(0);
  expect(screen.getByText(/Aucun groupe instructeur/u)).toBeVisible();
});
