import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importSamples } from "./run.mjs";
import { projectForSample } from "./fixtures.mjs";
import { openVerification } from "./disposable.mjs";

const { client, email } = await openVerification(
  process.argv.slice(2),
  "attachments-verifier@example.test",
);
const directory = await fs.mkdtemp(join(tmpdir(), "pitchou-onagre-attachments-"));
try {
  const sourceId = String(Date.now()),
    pieceId = `${sourceId}7`,
    key = `onagre-national:demandes:${sourceId}`;
  const body = Buffer.from("Synthetic Onagre attachment");
  const path = join(directory, "piece.pdf");
  await fs.writeFile(path, body);
  const manifest = new Map([
    [
      pieceId,
      {
        sourceId: pieceId,
        path,
        sha256: createHash("sha256").update(body).digest("hex"),
        mediaType: "application/pdf",
      },
    ],
  ]);
  const sample = {
    formatVersion: 1,
    identity: { sourceInstance: "onagre-national", sourceTable: "demandes", sourceId, key },
    proposal: {
      dossier: {
        source: "onagre",
        onagre_demande_identifier: `synthetic-attachments-${sourceId}`,
        name: "Synthetic attachments",
        depot_date: null,
      },
      records: [],
    },
    issues: [],
    source: {
      rows: {
        projet: [
          { projetid: sourceId, datereceptionprojet: null, codeprojet: "2099-01-01x-00001" },
        ],
        piecesjointes: [{ piecesjointesid: pieceId, nompj: "piece.pdf" }],
      },
    },
  };
  const run = async (attachments) => {
    const files = [];
    const [result] = await importSamples(client, [projectForSample(sample)], email, {
      files,
      attachments,
    });
    return { result, files };
  };
  const attachmentCount = async (dossierId) =>
    (
      await client.query("SELECT count(*)::int AS count FROM other_attachment WHERE dossier=$1", [
        dossierId,
      ])
    ).rows[0].count;

  // Without the original file, the piece is reported as unavailable.
  const unavailable = await run(new Map());
  assert.deepEqual(unavailable.result.enrichment.unavailableAttachments, [
    { sourceId: pieceId, name: "piece.pdf" },
  ]);
  const dossierId = unavailable.result.dossierId;
  // A later replay with a manifest links it once and queues its upload.
  const linked = await run(manifest);
  assert.deepEqual(
    linked.result.outcomes
      .filter((o) => ["file", "other_attachment"].includes(o.table))
      .map((o) => [o.table, o.status]),
    [
      ["file", "created"],
      ["other_attachment", "created"],
    ],
  );
  assert.equal(linked.files.length, 1);
  const again = await run(manifest);
  assert(again.result.outcomes.every((o) => o.status === "unchanged"));
  assert.equal(await attachmentCount(dossierId), 1);
  // A replay without the manifest keeps the link and lists nothing as removed.
  const withoutManifest = await run(new Map());
  assert(withoutManifest.result.outcomes.every((o) => o.status === "unchanged"));
  assert.deepEqual(withoutManifest.result.retainedRemovedRecords, []);
  assert.equal(await attachmentCount(dossierId), 1);

  // An attachment deleted in Pitchou stays deleted, with or without the manifest.
  await client.query("DELETE FROM other_attachment WHERE dossier=$1", [dossierId]);
  for (const attachments of [manifest, new Map()]) {
    const { result, files } = await run(attachments);
    assert.deepEqual(
      result.outcomes.filter((o) => o.status === "deleted").map((o) => o.sourceKey),
      [`onagre-national:piecesjointes:${pieceId}:attachment`],
    );
    assert.equal(files.length, 0);
    assert.equal(await attachmentCount(dossierId), 0);
  }
  console.log(
    "Passed attachment checks: unavailable originals reported, later linking without duplicates, local deletions kept. All database writes rolled back; no storage writes.",
  );
} finally {
  await fs.rm(directory, { recursive: true, force: true });
  await client.end();
}
