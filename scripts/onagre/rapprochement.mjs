import { readBundle } from "./bundle-import/bundle.mjs";
import {
  assertProductionTarget,
  connectProduction,
  connectStaging,
} from "./bundle-import/target.mjs";
import { parseRapprochementArguments } from "./rapprochement/args.mjs";
import { loadRapprochement } from "./rapprochement/load.mjs";

// Loads the projects the production import refused into the admin reconciliation page. It reads
// the reviewed production bundle and writes only the onagre_rapprochement_* tables.
const { environment, apply, path, sha256, confirmDatabase } = parseRapprochementArguments(
  process.argv.slice(2),
  process.env,
);
// Refuse a wrong container before reading the bundle; connectStaging checks the staging target.
if (environment === "production") assertProductionTarget(process.env, confirmDatabase);
const bundle = await readBundle(path, sha256, "production");
const client =
  environment === "production"
    ? await connectProduction(process.env, confirmDatabase)
    : await connectStaging(process.env);
try {
  await client.begin();
  const summary = await loadRapprochement(client, bundle.projects());
  await client.finish(apply);
  console.log(JSON.stringify({ environment, apply, ...summary }));
} finally {
  await client.end();
}
