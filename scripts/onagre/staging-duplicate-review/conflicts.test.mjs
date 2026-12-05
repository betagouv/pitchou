import test from "node:test";
import assert from "node:assert/strict";
import { connect, initialize } from "../local-import/connection.mjs";
import { groupPreparedDemandes } from "../local-import/projects.mjs";
import { assertNoUnreviewedDuplicates } from "../local-import/reconciliation.mjs";
import { readTargets, reviewableConflicts } from "./conflicts.mjs";
import { targetFacts } from "./build.mjs";

function project(projectId, name, reference) {
  return groupPreparedDemandes([
    {
      formatVersion: 1,
      identity: {
        sourceInstance: "onagre-national",
        sourceTable: "demandes",
        sourceId: `${projectId}1`,
        projetId: projectId,
        key: `onagre-national:demandes:${projectId}1`,
      },
      proposal: {
        dossier: {
          source: "onagre",
          name,
          onagre_demande_identifier: reference,
          depot_date: null,
          departments: ["17"],
        },
        records: [],
      },
      source: {
        rows: { projet: [{ projetid: projectId, nomprojet: name, codeprojet: null }] },
        relatedDemandes: [{ id: `${projectId}1`, code: reference }],
      },
    },
  ])[0];
}

test(
  "only the importer's rejections without a shared demande reference are reviewable",
  { skip: process.env.RUN_ONAGRE_DATABASE_TESTS !== "1" },
  async () => {
    const c = await connect(process.env);
    try {
      await c.begin();
      await initialize(c);
      const [named] = await c
        .trx("dossier")
        .insert({
          name: "Synthetic review title",
          departments: JSON.stringify(["17"]),
          depot_date: "2020-01-15T23:30:00Z",
        })
        .returning("id");
      const [referenced] = await c
        .trx("dossier")
        .insert({ name: "Unrelated", onagre_demande_identifier: "2099-00001-017-001" })
        .returning("id");
      await c.trx("decision_administrative").insert({
        dossier: named.id,
        signature_date: "2020-02-03",
      });
      const sameName = project("990100", "Synthetic review title", "2099-00002-017-001");
      const sameReference = project("990200", "Other title", "2099-00001-017-001");
      const unrelated = project("990300", "Nothing alike at all", "2099-00003-017-001");
      const conflicts = await reviewableConflicts(c, [sameName, sameReference, unrelated]);
      assert.deepEqual(
        conflicts.map(({ projectId, candidates }) => [
          projectId,
          candidates.map(({ dossierId, reasons }) => [dossierId, reasons]),
        ]),
        [["990100", [[named.id, ["same_name_and_department"]]]]],
      );
      await assert.rejects(
        assertNoUnreviewedDuplicates(c, [sameReference]),
        /require reconciliation/u,
      );
      assert.deepEqual(await reviewableConflicts(c, [unrelated]), []);
      const targets = await readTargets(c, [named.id, referenced.id]);
      assert.deepEqual(targetFacts(targets.get(named.id)), {
        reference: "",
        deposit: "2020-01-15",
        signatures: ["2020-02-03"],
        departments: ["17"],
        communes: [],
      });
      assert.deepEqual(targets.get(referenced.id).signatures, []);
    } finally {
      await c.end();
    }
  },
);
