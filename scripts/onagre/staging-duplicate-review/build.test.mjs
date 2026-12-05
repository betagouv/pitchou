import test from "node:test";
import assert from "node:assert/strict";
import { parseDuplicateBundle } from "../../../libs/server/src/onagre/duplicates/bundle.ts";
import { needsTeamReview, reviewProject, withoutExistingReviews } from "./build.mjs";

const demande = (id, fields = {}) => ({
  identity: { sourceId: String(id), key: `onagre-national:demandes:${id}` },
  proposal: {
    dossier: {
      onagre_demande_identifier: `2015-00${id}-041-001`,
      depot_date: null,
      ddep_depot_date: "2015-03-02",
      departments: ["41"],
      communes: [{ name: "Blois" }, { name: "Blois" }],
      ...fields,
    },
    records: [
      { table: "decision_administrative", values: { signature_date: "2015-06-01" } },
      { table: "decision_administrative", values: { signature_date: null } },
      { table: "avis_expert", values: { date_avis: "2015-05-01" } },
    ],
  },
});
const project = {
  identity: { sourceId: "42", key: "onagre-national:projet:42" },
  proposal: { name: "Inventaire amphibiens Loir et Cher" },
  demandes: [demande(101), demande(102, { communes: null, departments: null })],
  omittedDemandes: [{ id: "103" }],
};
const target = {
  id: 7,
  name: "Inventaire et suivi des populations d'Amphibiens du Loir et Cher",
  onagre_demande_identifier: null,
  depot_date: "2020-01-15",
  ddep_depot_date: null,
  departments: ["41"],
  communes: [{ name: "Blois" }],
  signatures: ["2020-04-01"],
};
const candidate = (reasons) => ({ dossierId: 7, reasons });

test("only conflicts without a shared demande reference need a team review", () => {
  assert.equal(needsTeamReview([]), false);
  assert.equal(needsTeamReview([candidate(["similar_name_and_department"])]), true);
  assert.equal(needsTeamReview([candidate(["project_reference"])]), true);
  assert.equal(
    needsTeamReview([
      candidate(["same_name_and_department"]),
      candidate(["demande_reference", "same_name_and_department"]),
    ]),
    false,
  );
});

test("a rejected project becomes a valid review with every demande and candidate", () => {
  const row = reviewProject(
    project,
    [candidate(["project_reference", "similar_name_and_department"])],
    new Map([[7, target]]),
  );
  assert.deepEqual(
    parseDuplicateBundle({ format: "pitchou-onagre-duplicate-review-v1", projects: [row] }),
    [row],
  );
  const { payload } = row;
  assert.equal(payload.projectId, "42");
  assert.deepEqual(payload.omittedDemandeIds, ["103"]);
  assert.deepEqual(
    payload.demandes.map(({ key, linkedDossierId }) => [key, linkedDossierId]),
    [
      ["onagre-national:demandes:101", null],
      ["onagre-national:demandes:102", null],
    ],
  );
  assert.deepEqual(payload.demandes[0], {
    ...payload.demandes[0],
    deposit: "2015-03-02",
    signatures: ["2015-06-01"],
    departments: ["41"],
    communes: ["Blois"],
  });
  assert.deepEqual([payload.demandes[1].departments, payload.demandes[1].communes], [[], []]);
  assert.deepEqual(payload.candidates, [
    {
      reference: "",
      deposit: "2020-01-15",
      signatures: ["2020-04-01"],
      departments: ["41"],
      communes: ["Blois"],
      id: 7,
      name: target.name,
      relationship: "Même numéro de projet Onagre ; Nom proche, même département",
    },
  ]);
  assert.throws(() => reviewProject(project, [candidate(["project_reference"])], new Map()));
});

test("projects already under review are left untouched", () => {
  const row = reviewProject(project, [candidate(["project_reference"])], new Map([[7, target]]));
  const other = { ...row, project_id: "43", payload: { ...row.payload, projectId: "43" } };
  const sameDemande = {
    project_id: "99",
    payload: { demandes: [{ key: "onagre-national:demandes:102" }] },
  };
  assert.deepEqual(withoutExistingReviews([row], []), { kept: [row], skipped: [] });
  assert.deepEqual(withoutExistingReviews([row], [{ project_id: "42", payload: row.payload }]), {
    kept: [],
    skipped: [row],
  });
  assert.deepEqual(withoutExistingReviews([row, other], [sameDemande]).skipped, [row, other]);
});
