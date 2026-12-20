import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, expect, test, vi } from "vitest";
import SaisieEspeces from "./SaisieEspeces.svelte";
import type { DescriptionMenacesEspeces, EspeceProtegee } from "@pitchou/types/especes.d.ts";

vi.mock("#lib/especes/activitesMethodesMoyensDePoursuite.ts", () => ({
  loadActivitesMethodesMoyensDePoursuite: vi.fn().mockResolvedValue({}),
}));

const espece: EspeceProtegee = {
  CD_REF: "1",
  nomsVernaculaires: new Set(["Espèce de test"]),
  nomsScientifiques: new Set(["Species test"]),
  classification: "flore",
  CD_TYPE_STATUTS: new Set(),
  espèceMinistérielle: undefined,
  espèceCNPN: undefined,
};
const referentiel = { oiseau: new Map(), "faune non-oiseau": new Map(), flore: new Map() };
const docsUrl = "https://betagouv.github.io/pitchou/projet-pitchou/technique/fichier-especes-ods";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function selectFile(input: HTMLElement, file: File) {
  const transfer = new DataTransfer();
  transfer.items.add(file);
  await fireEvent.input(input, { target: { files: transfer.files } });
}

async function openImport(
  importOds: (buffer: ArrayBuffer) => Promise<DescriptionMenacesEspeces>,
  file = new File(["synthetic spreadsheet"], "test.ods"),
) {
  const { container } = render(SaisieEspeces, {
    espècesProtégéesParClassification: { oiseau: [], "faune non-oiseau": [], flore: [espece] },
    activitesParClassificationEtreVivant: referentiel,
    méthodesParClassificationEtreVivant: referentiel,
    transportsParClassificationEtreVivant: referentiel,
    importDescriptionMenacesEspècesFromOds: importOds,
    oiseauxAtteints: [],
    faunesNonOiseauxAtteintes: [],
    floresAtteintes: [],
  });
  const dialog = container.querySelector<HTMLDialogElement>("#modale-préremplir-depuis-import")!;
  dialog.showModal();
  const conceal = vi.fn(() => dialog.close());
  vi.stubGlobal("dsfr", () => ({ modal: { conceal } }));
  const input = within(dialog).getByLabelText("Importer un fichier d'espèces");
  await selectFile(input, file);
  const submit = within(dialog).getByRole("button", { name: "Pré-remplir" });
  return { dialog, conceal, submit, input };
}

test("rejects oversized spreadsheets before reading and accepts a retry at 20 MiB", async () => {
  const limit = 20 * 1024 * 1024;
  const oversized = new File([new Uint8Array(limit + 1)], "especes.ods");
  const read = vi.spyOn(oversized, "arrayBuffer");
  const parse = vi.fn().mockResolvedValue({
    oiseau: [],
    "faune non-oiseau": [],
    flore: [{ espèce: espece }],
  });
  const { dialog, submit, input, conceal } = await openImport(parse, oversized);
  await fireEvent.click(submit);

  expect(read).not.toHaveBeenCalled();
  expect(parse).not.toHaveBeenCalled();
  expect(dialog.open).toBe(true);
  expect(within(dialog).getByRole("alert").textContent).toContain("20 Mo");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(input.getAttribute("accept")).toBe(".ods,.xlsx");
  expect(dialog.querySelector(".fr-hint-text")?.textContent).toContain("20 Mo");

  await selectFile(input, new File([new Uint8Array(limit)], "especes.xlsx"));
  expect(input.getAttribute("aria-invalid")).toBe("false");
  expect(dialog.querySelector(".fr-message--error")).toBeNull();
  await fireEvent.click(submit);
  await waitFor(() => expect(conceal).toHaveBeenCalledOnce());
  expect(parse.mock.calls[0][0].byteLength).toBe(limit);
  expect(screen.getByDisplayValue(/Espèce de test/u)).toBeTruthy();
});

test("renders spreadsheet parser messages as literal text", async () => {
  const message = "Erreur de colonne\n<b>Valeur du tableur</b>";
  const importOds = vi.fn().mockRejectedValue(new Error(message));
  const { dialog, submit, conceal } = await openImport(importOds);
  await fireEvent.click(submit);

  await waitFor(() => {
    const error = dialog.querySelector(".fr-message--error");
    expect(error?.textContent?.trim()).toBe(message);
    expect(error?.querySelector("b")).toBeNull();
  });
  expect(conceal).not.toHaveBeenCalled();
});

test("keeps the trusted documentation link and populates the form after a successful retry", async () => {
  const description: DescriptionMenacesEspeces = {
    oiseau: [],
    "faune non-oiseau": [],
    flore: [{ espèce: espece }],
  };
  const importOds = vi
    .fn()
    .mockRejectedValueOnce(new Error("structure du tableur", { cause: "format incorrect" }))
    .mockResolvedValueOnce(description);
  const { dialog, submit, conceal } = await openImport(importOds);
  await fireEvent.click(submit);

  const error = await within(dialog).findByText(/Le fichier ne respecte pas le format/u);
  expect(error.querySelector("a")).toBeNull();
  const link = within(dialog).getByRole("link", {
    name: "la documentation des fichiers d'espèces",
  });
  expect(link.getAttribute("href")).toBe(docsUrl);

  await fireEvent.click(submit);
  await waitFor(() => expect(conceal).toHaveBeenCalledOnce());
  expect(dialog.open).toBe(false);
  expect(dialog.querySelector(".fr-message--error")).toBeNull();
  expect(screen.getByDisplayValue(/Espèce de test/u)).toBeTruthy();
});
