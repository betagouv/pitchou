import test from "node:test";
import assert from "node:assert/strict";
import { derivedDepotDate } from "./depot.mjs";

function sample({ projetDate = null, demandeDate = null, projetId = "7" } = {}) {
  return {
    identity: { projetId: "7" },
    source: {
      rows: {
        projet: [{ projetid: projetId, datereceptionprojet: projetDate }],
      },
    },
    proposal: { dossier: { depot_date: null, ddep_depot_date: demandeDate } },
  };
}

test("depot date keeps the earliest of the project and demande reception dates", () => {
  assert.equal(
    derivedDepotDate(sample({ projetDate: "2020-02-05", demandeDate: "2021-03-01" })),
    "2020-02-05T00:00:00.000Z",
  );
  assert.equal(
    derivedDepotDate(sample({ projetDate: "2021-03-01", demandeDate: "2020-02-05" })),
    "2020-02-05T00:00:00.000Z",
  );
});

test("depot date falls back to whichever reception date is known", () => {
  assert.equal(derivedDepotDate(sample({ projetDate: "2019-12-31" })), "2019-12-31T00:00:00.000Z");
  assert.equal(derivedDepotDate(sample({ demandeDate: "2018-01-02" })), "2018-01-02T00:00:00.000Z");
  assert.equal(derivedDepotDate(sample()), null);
});

test("depot date requires the source project row", () => {
  assert.throws(
    () => derivedDepotDate(sample({ demandeDate: "2020-02-05", projetId: "8" })),
    /projet row/u,
  );
});

test("depot date rejects invalid source dates", () => {
  assert.throws(
    () => derivedDepotDate(sample({ projetDate: "2025-02-30" })),
    /datereceptionprojet/u,
  );
  assert.throws(
    () => derivedDepotDate(sample({ projetDate: "05/02/2020" })),
    /datereceptionprojet/u,
  );
});
