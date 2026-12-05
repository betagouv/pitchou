// Lists rejected projects for the team in the admin duplicate review; never creates or links dossiers.
import { readBundle } from "./staging-import/bundle.mjs";
import { connect } from "./staging-import/target.mjs";
import { initialize } from "./local-import/connection.mjs";
import { stageDuplicateBundle } from "../../libs/server/src/onagre/duplicates/bundle.ts";
import { reviewProject, withoutExistingReviews } from "./staging-duplicate-review/build.mjs";
import {
  readExistingReviews,
  readTargets,
  reviewableConflicts,
} from "./staging-duplicate-review/conflicts.mjs";

const args = process.argv.slice(2);
const apply = args[0] === "--apply";
if (apply) args.shift();
if (args.length !== 2)
  throw new Error("Usage: staging-duplicate-review.mjs [--apply] bundle.json.gz SHA256");
const [path, sha256] = args;
const bundle = await readBundle(path, sha256);
const client = await connect(process.env);

async function inTransaction(commit, work) {
  await client.begin();
  try {
    await initialize(client, "staging");
    const result = await work();
    await client.finish(commit);
    return result;
  } catch (error) {
    await client.finish(false);
    throw error;
  }
}

try {
  const conflicts = [];
  let chunk = [],
    seen = 0;
  // Short read-only transactions keep the importer's dossier lock brief.
  const check = async () => {
    const projects = chunk;
    chunk = [];
    for (const conflict of await inTransaction(false, () => reviewableConflicts(client, projects)))
      conflicts.push({
        project: projects.find(({ identity }) => identity.sourceId === conflict.projectId),
        candidates: conflict.candidates,
      });
  };
  for await (const { project } of bundle.projects()) {
    seen++;
    chunk.push(project);
    if (chunk.length === 200) await check();
  }
  await check();
  const { kept, skipped } = await inTransaction(false, async () => {
    const targets = await readTargets(client, [
      ...new Set(conflicts.flatMap(({ candidates }) => candidates.map((c) => c.dossierId))),
    ]);
    const rows = conflicts.map(({ project, candidates }) =>
      reviewProject(project, candidates, targets),
    );
    return withoutExistingReviews(rows, await readExistingReviews(client));
  });
  const staged =
    apply && kept.length > 0
      ? await inTransaction(true, () =>
          stageDuplicateBundle(client.trx, {
            format: "pitchou-onagre-duplicate-review-v1",
            projects: kept,
          }),
        )
      : null;
  console.log(
    JSON.stringify({
      mode: apply ? "apply" : "dry-run",
      projects: seen,
      reviewable: conflicts.length,
      alreadyInReview: skipped.map((row) => row.project_id),
      staged,
    }),
  );
} finally {
  await client.end();
}
