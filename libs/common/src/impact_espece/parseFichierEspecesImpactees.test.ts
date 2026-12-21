import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";

import { parseFichierEspecesImpactees } from "./parseFichierEspecesImpactees.ts";
import {
  assertSpeciesSpreadsheet,
  importDescriptionMenacesEspecesFromOdsArrayBuffer,
} from "../especesUtils.ts";
import {
  CAPTURE,
  OISEAU,
  especeByCD_REF,
  ods,
  referentiel,
  xlsx,
  type Cellule,
} from "./parseFichierEspecesImpactees.fixture.ts";

const parse = (fichier: ArrayBuffer) =>
  parseFichierEspecesImpactees(fichier, especeByCD_REF, referentiel);

describe("parseFichierEspecesImpactees", () => {
  const HEADERS = ["CD_REF", "nombre individus", "identifiant pitchou activité"];

  it("keeps source row numbers and the last matching field after skipping notes", async () => {
    const file = await ods(
      ["Notes", "CD_REF", "nombre individus", "nombre individus"],
      [["note"], ["", 2437, "1-10", "11-100"], ["note", " "], ["", 404404]],
    );
    const { impactEspece, anomalies } = await parse(file);
    expect(impactEspece.oiseau).toMatchObject([{ espèce: OISEAU, nombreIndividus: "11-100" }]);
    expect(anomalies).toMatchObject([{ classification: "oiseau", ligne: 5 }]);
  });

  it("imports a validated ODS with a title before its header", async () => {
    const file = await ods(["Inventaire"], [HEADERS, [2437, "11-100", "P-2-1"], [404404]]);
    await assertSpeciesSpreadsheet(file);
    const { impactEspece, anomalies } = await parse(file);
    expect(impactEspece.oiseau).toMatchObject([{ espèce: OISEAU, nombreIndividus: "11-100" }]);
    expect(anomalies).toMatchObject([{ classification: "oiseau", ligne: 4 }]);
  });

  it("imports a validated XLSX despite a padded tab and header and an empty notes tab", async () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([]), "Notes");
    const sheet = XLSX.utils.aoa_to_sheet([[" CD_REF "], ["  "], [" 2437 "]]);
    XLSX.utils.book_append_sheet(workbook, sheet, " Oiseau ");
    const file = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
    await assertSpeciesSpreadsheet(file);
    const { impactEspece, anomalies } = await parse(file);
    expect(impactEspece.oiseau).toMatchObject([{ espèce: OISEAU }]);
    expect(anomalies).toEqual([]);
  });

  it("uses the last exact CD_REF column for both validation and import", async () => {
    const file = xlsx(["CD_REF", "CD_REF", " CD_REF "], [["", 2437, 404404]]);
    await assertSpeciesSpreadsheet(file);
    const { impactEspece, anomalies } = await parse(file);
    expect(impactEspece.oiseau).toMatchObject([{ espèce: OISEAU }]);
    expect(anomalies).toEqual([]);
  });

  it("reports the original XLSX row when the used range starts below row one", async () => {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.sheet_add_aoa({}, [["CD_REF"], [], [404404]], { origin: "B5" });
    sheet["!ref"] = "B5:B7";
    XLSX.utils.book_append_sheet(workbook, sheet, "oiseau");
    const { anomalies } = await parse(XLSX.write(workbook, { type: "array", bookType: "xlsx" }));
    expect(anomalies).toMatchObject([{ classification: "oiseau", ligne: 7 }]);
  });

  it("prefers the standard faune tab when both spellings contain data", async () => {
    const workbook = XLSX.utils.book_new();
    for (const [name, id] of [
      ["faune_non-oiseau", "111"],
      ["faune non-oiseau", "222"],
    ]) {
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["CD_REF"], [id]]), name);
    }
    const { anomalies } = await parse(XLSX.write(workbook, { type: "array", bookType: "xlsx" }));
    expect(anomalies).toMatchObject([
      { classification: "faune non-oiseau", message: expect.stringContaining("222") },
    ]);
  });

  it("reads a well-formed file without anomalie", async () => {
    const { impactEspece, anomalies } = await parse(
      await ods(HEADERS, [["2437", "11-100", "P-2-1"]]),
    );

    expect(anomalies).toEqual([]);
    expect(impactEspece.oiseau).toHaveLength(1);
    expect(impactEspece.oiseau[0].espèce).toBe(OISEAU);
    expect(impactEspece.oiseau[0].activité).toBe(CAPTURE);
    expect(impactEspece.oiseau[0].nombreIndividus).toBe("11-100");
  });

  it("keeps the other lines when one espèce is unknown", async () => {
    const { impactEspece, anomalies } = await parse(
      await ods(HEADERS, [
        ["404404", "1-10", "P-2-1"],
        ["2437", "11-100", "P-2-1"],
      ]),
    );

    expect(impactEspece.oiseau).toHaveLength(1);
    expect(impactEspece.oiseau[0].espèce).toBe(OISEAU);
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0]).toMatchObject({ classification: "oiseau", ligne: 2 });
    expect(anomalies[0].message).toContain("404404");
  });

  it("drops a line whose type d'impact is unknown", async () => {
    const { impactEspece, anomalies } = await parse(await ods(HEADERS, [["2437", "1-10", "P-99"]]));

    expect(impactEspece.oiseau).toHaveLength(0);
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0].message).toContain("P-99");
  });

  it("drops a line whose méthode code is unknown", async () => {
    const { impactEspece, anomalies } = await parse(
      await ods([...HEADERS, "code méthode"], [["2437", "1-10", "P-2-1", "42"]]),
    );

    expect(impactEspece.oiseau).toHaveLength(0);
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0].message).toContain("42");
  });

  it("drops a line whose espèce belongs to another classification", async () => {
    const { impactEspece, anomalies } = await parse(
      await ods(HEADERS, [["99999", "1-10", "P-2-1"]]),
    );

    expect(impactEspece.oiseau).toHaveLength(0);
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0].message).toContain("flore");
  });

  it("drops a criterion the type d'impact does not accept, and keeps the line", async () => {
    const { impactEspece, anomalies } = await parse(
      await ods([...HEADERS, "nids"], [["2437", "1-10", "P-2-1", 3]]),
    );

    expect(impactEspece.oiseau).toHaveLength(1);
    expect(impactEspece.oiseau[0].nombreNids).toBeUndefined();
    expect(impactEspece.oiseau[0].nombreIndividus).toBe("1-10");
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0].message).toContain("nids");
  });

  it("reports an unreadable file as a single anomalie", async () => {
    const { impactEspece, anomalies } = await parse(
      new TextEncoder().encode("pas un tableur").buffer,
    );

    expect(impactEspece.oiseau).toHaveLength(0);
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0].ligne).toBeUndefined();
  });

  it("guesses the type d'impact of a file predating the identifiant Pitchou column", async () => {
    // Version 1.1.0 added « identifiant pitchou activité ». Older files only carry the European
    // code, and code 2 means P-2-1.
    const { impactEspece, anomalies } = await parse(
      await ods(["CD_REF", "nombre individus", "code activité"], [["2437", "1-10", "2"]]),
    );

    expect(anomalies).toEqual([]);
    expect(impactEspece.oiseau[0].activité).toBe(CAPTURE);
  });

  it("reads an .xlsx exactly like the equivalent .ods", async () => {
    const rows: Cellule[][] = [[2437, "11-100", "P-2-1"]];

    const fromOds = await parse(await ods(HEADERS, rows));
    const fromXlsx = await parse(xlsx(HEADERS, rows));

    expect(fromXlsx).toEqual(fromOds);
    expect(fromXlsx.anomalies).toEqual([]);
  });
});

describe("importDescriptionMenacesEspecesFromOdsArrayBuffer", () => {
  it("still throws on the first anomalie", async () => {
    const fichier = await ods(["CD_REF", "identifiant pitchou activité"], [["404404", "P-2-1"]]);

    await expect(
      importDescriptionMenacesEspecesFromOdsArrayBuffer(
        fichier,
        especeByCD_REF,
        referentiel.activités,
        referentiel.méthodes,
        referentiel.moyensDePoursuite,
      ),
    ).rejects.toThrow(/404404/u);
  });
});
