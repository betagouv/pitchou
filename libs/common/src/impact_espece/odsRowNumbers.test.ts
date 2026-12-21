import { TextReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";
import { expect, test } from "vitest";
import { parseFichierEspecesImpactees } from "./parseFichierEspecesImpactees.ts";
import { especeByCD_REF, OISEAU, referentiel } from "./parseFichierEspecesImpactees.fixture.ts";

async function workbook(tables: string) {
  const zip = new ZipWriter(new Uint8ArrayWriter());
  await zip.add("mimetype", new TextReader("application/vnd.oasis.opendocument.spreadsheet"), {
    level: 0,
  });
  await zip.add(
    "content.xml",
    new TextReader(`
    <office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
      xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
      xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
      <office:body><office:spreadsheet>${tables}</office:spreadsheet></office:body>
    </office:document-content>`),
  );
  return Uint8Array.from(await zip.close()).buffer;
}

function row(value: string) {
  return `<table:table-row><table:table-cell office:value-type="string"><text:p>${value}</text:p></table:table-cell></table:table-row>`;
}

test.each([
  ["3", 5],
  [" +3 ", 5],
  ["1048574", 1_048_576],
] as const)("reports the worksheet row after %s repeated blanks", async (repeat, expected) => {
  const file = await workbook(`
    <table:table table:name="Notes &amp; remarques"/>
    <table:table table:name="oiseau">
      ${row("CD_REF")}
      <table:table-row table:number-rows-repeated="${repeat}"><table:table-cell/></table:table-row>
      ${row("404404")}
    </table:table>`);
  const { anomalies } = await parseFichierEspecesImpactees(file, especeByCD_REF, referentiel);
  expect(anomalies).toMatchObject([{ classification: "oiseau", ligne: expected }]);
});

test("counts repeats before the header and within each selected tab independently", async () => {
  const file = await workbook(`
    <table:table table:name=" Oiseau ">
      <table:table-row table:number-rows-repeated="2"/>
      ${row("CD_REF")}${row("2437")}${row("404404")}
      <table:table-row table:number-rows-repeated="4"/>
      ${row("404405")}
    </table:table>
    <table:table table:name="flore">${row("CD_REF")}${row("404406")}</table:table>`);
  const { anomalies, impactEspece } = await parseFichierEspecesImpactees(
    file,
    especeByCD_REF,
    referentiel,
  );
  expect(impactEspece.oiseau).toMatchObject([{ espèce: OISEAU }]);
  expect(anomalies).toMatchObject([
    { classification: "oiseau", ligne: 5 },
    { classification: "oiseau", ligne: 10 },
    { classification: "flore", ligne: 2 },
  ]);
});

test("uses the same tab as the importer when the legacy and standard names coexist", async () => {
  const file = await workbook(`
    <table:table table:name="faune_non-oiseau">${row("CD_REF")}${row("404404")}</table:table>
    <table:table table:name="faune non-oiseau">
      ${row("CD_REF")}
      <table:table-row table:number-rows-repeated="8"/>
      ${row("404405")}
    </table:table>`);
  const { anomalies } = await parseFichierEspecesImpactees(file, especeByCD_REF, referentiel);
  expect(anomalies).toMatchObject([
    { classification: "faune non-oiseau", ligne: 10, message: expect.stringContaining("404405") },
  ]);
});

test("preserves imported species and original warnings when repeat counts are invalid", async () => {
  const file = await workbook(`
    <table:table table:name="oiseau">
      ${row("CD_REF")}${row("2437")}
      <table:table-row table:number-rows-repeated="3"/>
      ${row("404404")}
      <table:table-row table:number-rows-repeated="0"/>
      ${row("404405")}
    </table:table>`);
  const { anomalies, impactEspece } = await parseFichierEspecesImpactees(
    file,
    especeByCD_REF,
    referentiel,
  );
  expect(impactEspece.oiseau).toMatchObject([{ espèce: OISEAU }]);
  expect(anomalies).toMatchObject([{ ligne: 4 }, { ligne: 6 }]);
});
