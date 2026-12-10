import { afterEach, expect, test, vi } from "vitest";
import { tick } from "svelte";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import DossierDemandes from "./DossierDemandes.svelte";
import { fetchDossierWorkspace } from "./demandes.ts";
import type { DossierWorkspace } from "@pitchou/types/dossierDemandes.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

vi.mock(import("./demandes.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  fetchDossierWorkspace: vi.fn(),
}));
vi.mock("$app/navigation", () => ({ goto: vi.fn() }));

afterEach(cleanup);

const workspace = (labels: string[]): DossierWorkspace => ({
  projet: { id: "projet", name: "Effarouchement oiseaux aéroport" },
  access: "complet",
  demandes: labels.map((label, index) => ({
    id: (123 + index) as DossierId,
    label,
    phase: "Instruction",
  })),
});

test("a project with several demandes lists them all next to « Demandes du projet »", async () => {
  vi.mocked(fetchDossierWorkspace).mockResolvedValue(
    workspace(["2021-01158-041-001 — Cannes (06)", "2021-01158-041-005 — Nice (06)"]),
  );
  render(DossierDemandes, { dossierId: 123 });
  const switcher = await screen.findByRole("button", {
    name: "Demandes du projet 2021-01158-041-001 — Cannes (06)",
  });
  await fireEvent.click(switcher);
  expect(screen.getByRole("menu", { name: "Demandes du projet" })).toBeTruthy();
  const options = screen.getAllByRole("menuitemradio");
  expect(options.map((option) => option.getAttribute("aria-checked"))).toEqual(["true", "false"]);
  expect(options[1].textContent).toContain("2021-01158-041-005 — Nice (06)");
});

test("a demande alone in its project shows no row", async () => {
  vi.mocked(fetchDossierWorkspace).mockResolvedValue(workspace(["Demande unique"]));
  render(DossierDemandes, { dossierId: 123 });
  await waitFor(() => expect(fetchDossierWorkspace).toHaveBeenCalled());
  await vi.mocked(fetchDossierWorkspace).mock.results[0].value;
  await tick();
  expect(screen.queryByText("Demandes du projet")).toBeNull();
});

test("a failed load is noted discreetly, without an alert", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(fetchDossierWorkspace).mockRejectedValue(new Error("Indisponible"));
  render(DossierDemandes, { dossierId: 123 });
  await screen.findByText("Les autres demandes du projet n’ont pas pu être chargées.");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(error).toHaveBeenCalled();
  error.mockRestore();
});
