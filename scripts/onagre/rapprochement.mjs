import { readBundle } from "./bundle-import/bundle.mjs";
import { parseArguments } from "./bundle-import/args.mjs";
import { assertProductionTarget, connectProduction } from "./bundle-import/target.mjs";
import { loadRapprochement } from "./rapprochement/load.mjs";

// Loads the projects the production import refused into the admin reconciliation page. It reads
// the reviewed production bundle and writes only the onagre_rapprochement_* tables.
const { apply, path, sha256, confirmDatabase } = parseArguments(
  process.argv.slice(2),
  "production",
);
assertProductionTarget(process.env, confirmDatabase);
const bundle = await readBundle(path, sha256, "production");
const client = await connectProduction(process.env, confirmDatabase);
try {
  await client.begin();
  const summary = await loadRapprochement(client, bundle.projects());
  await client.finish(apply);
  console.log(JSON.stringify({ apply, ...summary }));
} finally {
  await client.end();
}
