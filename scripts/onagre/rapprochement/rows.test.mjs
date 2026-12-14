import { test } from "node:test";
import assert from "node:assert/strict";
import { infosOnagre, rapprochementRows } from "./rows.mjs";

const demande = (id, reference, dates = {}) => ({
  identity: { sourceTable: "demandes", sourceId: id },
  proposal: { dossier: { onagre_demande_identifier: reference, depot_date: null, ...dates } },
});
const project = {
  identity: { sourceId: "100" },
  proposal: { name: "Parc éolien" },
  demandes: [
    demande("1", "2015-00001-042-001", { ddep_depot_date: "2015-02-01" }),
    demande("2", "2015-00001-042-002"),
    demande("3", ""),
  ],
};

test("links a demande to the single dossier that has its reference", () => {
  const rows = rapprochementRows(project, [
    { dossierId: 7, reasons: ["demande_reference"], demandeIds: ["1"] },
    { dossierId: 8, reasons: ["similar_name_and_department"], demandeIds: [] },
    { dossierId: 9, reasons: ["demande_reference"], demandeIds: ["2"] },
    { dossierId: 10, reasons: ["demande_reference", "project_reference"], demandeIds: ["2"] },
  ]);
  assert.deepEqual(rows.projet, { onagre_projet_id: "100", nom: "Parc éolien", code_projet: null });
  assert.deepEqual(
    rows.demandes.map((d) => [
      d.onagre_demande_id,
      d.reference,
      d.date_depot,
      d.statut,
      d.dossier_lie,
    ]),
    [
      ["1", "2015-00001-042-001", "2015-02-01", "liee", 7],
      // Two dossiers share its reference: the admin chooses.
      ["2", "2015-00001-042-002", null, "a_examiner", null],
      ["3", null, null, "a_examiner", null],
    ],
  );
  assert.equal(rows.candidats.length, 4);
});

test("ignores a reference match found on another project's demande", () => {
  const rows = rapprochementRows(project, [
    { dossierId: 7, reasons: ["demande_reference"], demandeIds: ["99"] },
    {
      dossierId: 8,
      reasons: ["demande_reference", "same_name_and_department"],
      demandeIds: ["99"],
    },
  ]);
  assert.deepEqual(rows.candidats, [
    {
      onagre_projet_id: "100",
      dossier: 8,
      raisons: ["same_name_and_department"],
      onagre_demande_ids: [],
    },
  ]);
  assert.ok(rows.demandes.every((d) => d.statut === "a_examiner"));
});

test("keeps what the page shows of a demande, without contact details", () => {
  assert.deepEqual(
    infosOnagre({
      dossier: {
        main_activite: "demande-scientifique",
        motif_derogation: " Protection de la faune ",
        description: "",
        no_other_satisfactory_solution_justification: null,
        communes: [{ name: "Ossès", code: "64436", postalCode: "64780" }, { name: "Bayonne" }],
        departments: ["64"],
      },
      porteur: {
        type: "personne_physique",
        values: { first_names: "Camille", last_name: "Durand", email: "c@example.org" },
      },
      speciesImpacts: [
        { values: { cd_ref: "444432" } },
        { values: { cd_ref: "444432" } },
        { values: {} },
      ],
    }),
    {
      porteur: "Camille Durand",
      activite: "demande-scientifique",
      motifDerogation: "Protection de la faune",
      description: null,
      justification: null,
      communes: ["Ossès (64436)", "Bayonne"],
      departements: ["64"],
      especes: ["444432"],
    },
  );
  assert.equal(
    infosOnagre({
      dossier: {},
      porteur: { type: "personne_morale", values: { legal_name: "SARL" } },
    }).porteur,
    "SARL",
  );
  assert.equal(infosOnagre({ dossier: {}, porteur: null }).porteur, null);
});

test("reads the project code from the original Onagre project row", () => {
  const withRow = {
    ...project,
    demandes: project.demandes.map((d) => ({
      ...d,
      source: { rows: { projet: [{ projetid: "100", codeprojet: "P-100" }] } },
    })),
  };
  assert.equal(rapprochementRows(withRow, []).projet.code_projet, "P-100");
  assert.equal(rapprochementRows(project, []).projet.code_projet, null);
});
