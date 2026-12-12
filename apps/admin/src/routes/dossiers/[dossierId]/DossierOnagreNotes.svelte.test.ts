import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/svelte";
import type { OnagreDossierNote } from "@pitchou/types/onagreDossierNote.ts";
import DossierOnagreNotes from "./DossierOnagreNotes.svelte";

afterEach(cleanup);

const note = (kind: OnagreDossierNote["kind"], content: string): OnagreDossierNote => ({
  id: kind,
  kind,
  content,
  created_at: new Date("2026-12-03T10:00:00Z"),
});

test("lists the demande creator first, under its category heading", () => {
  render(DossierOnagreNotes, {
    notes: [
      note("species_precision", "Onagre · Précisions sur les espèces et impacts\n\nMilvus milvus"),
      note(
        "demande_creator",
        "Onagre · Créateur de la demande\n\nNom : DUPONT Marie\nService : DREAL Occitanie",
      ),
    ],
  });

  expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
    "Créateur de la demande",
    "Espèces et impacts",
  ]);
  const [creator] = screen.getAllByRole("article");
  expect(creator.querySelector("p")?.textContent).toBe(
    "Nom : DUPONT Marie\nService : DREAL Occitanie",
  );
  expect(screen.queryByText(/Onagre · /u)).toBeNull();
});
