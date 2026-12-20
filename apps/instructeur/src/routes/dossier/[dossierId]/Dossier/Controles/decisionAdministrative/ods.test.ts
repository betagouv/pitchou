import { BlobWriter, TextReader, ZipWriter } from "@zip.js/zip.js";
import { expect, test } from "vitest";
import { readPrescriptionRows } from "./ods.ts";

async function ods(rows: string, extra = "") {
  const zip = new ZipWriter(new BlobWriter());
  const xml = `<office:document-content xmlns:office="urn:office" xmlns:table="urn:table" xmlns:text="urn:text">
    <office:body><office:spreadsheet>
      <table:table table:name="Prescriptions">${rows}</table:table>
      ${extra}
    </office:spreadsheet></office:body>
  </office:document-content>`;
  await zip.add("content.xml", new TextReader(xml));
  return zip.close();
}

const row = (cells: string) => `<table:table-row>${cells}</table:table-row>`;
const cell = (value: string) =>
  `<table:table-cell office:value-type="string"><text:p>${value}</text:p></table:table-cell>`;
const header = row(cell("Description"));

test("preserves rich text, dates and blank columns and only converts the first sheet", async () => {
  const blanks = '<table:table-cell table:number-columns-repeated="2"/>';
  const columns = row(cell("Description") + blanks + cell("Date échéance"));
  const values = row(`
    <table:table-cell office:value-type="string">
      <office:annotation><text:p>Commentaire privé</text:p></office:annotation>
      <text:p>Suivi <text:span>écologique</text:span></text:p><text:p>Juin &amp; juillet</text:p>
    </table:table-cell>
    ${blanks}
    <table:table-cell office:value-type="date" office:date-value="2027-06-01"/>
    <table:table-cell table:number-columns-repeated="16380"/>`);
  const second = `<table:table table:name="Notes">${header}${row(cell("Autre"))}</table:table>`;
  const file = await ods(row(blanks) + columns + values, second);
  expect(await readPrescriptionRows(file)).toEqual([
    expect.objectContaining({
      Description: "Suivi écologique\nJuin & juillet",
      "Date échéance": new Date("2027-06-01"),
    }),
  ]);
});

test("rejects excessive cell expansion before building objects", async () => {
  const repeated =
    '<table:table-cell office:value-type="float" office:value="1" table:number-columns-repeated="250001"/>';
  await expect(readPrescriptionRows(await ods(header + row(repeated)))).rejects.toThrow(
    "répartissez",
  );
});

test("counts the header width for every non-empty row, even sparse ones", async () => {
  const wide = row(
    '<table:table-cell table:number-columns-repeated="9999"/>' + cell("Description"),
  );
  await expect(readPrescriptionRows(await ods(wide + row(cell("x")).repeat(25)))).rejects.toThrow(
    "répartissez",
  );
});

test("rejects malformed XML even after a complete row", async () => {
  const file = await ods(header + row(cell("Suivi")) + "<table:table-row>");
  await expect(readPrescriptionRows(file)).rejects.toThrow("tableur ODS valide");
});

test("limits the inflated XML even when its archive is small", async () => {
  const zip = new ZipWriter(new BlobWriter());
  const block = new Uint8Array(1024 * 1024).fill(32);
  let blocks = 65;
  await zip.add(
    "content.xml",
    new ReadableStream({
      pull(controller) {
        if (blocks-- > 0) controller.enqueue(block);
        else controller.close();
      },
    }),
    { level: 1 },
  );
  const file = await zip.close();
  expect(file.size).toBeLessThan(1024 * 1024);
  await expect(readPrescriptionRows(file)).rejects.toThrow("répartissez");
});

test("rejects deeply nested XML", async () => {
  const file = await ods("<text:span>".repeat(65) + "</text:span>".repeat(65));
  await expect(readPrescriptionRows(file)).rejects.toThrow("répartissez");
});
