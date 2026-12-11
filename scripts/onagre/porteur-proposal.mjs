import { readFile } from "node:fs/promises";
import { readBundle } from "./bundle-import/bundle.mjs";
import { porteurProposal } from "./local-import/actors.mjs";

// Prints the porteur that a replay of this demande compares with the registry, for the conflict
// procedure of IMPORT-REFERENCE.md. Read it from the bundle part that will be imported: a bundle
// harmonises company metadata across projects.
const usage = `Usage: porteur-proposal.mjs projet.json <demande key>
       porteur-proposal.mjs <staging|production> bundle-part.json.gz SHA256 <demande key>`;
const args = process.argv.slice(2);
const demandeKey = args.at(-1);
if (![2, 4].includes(args.length) || !/^onagre-national:[a-z]+:\d+/u.test(demandeKey ?? ""))
  throw new Error(usage);

async function* projects() {
  if (args.length === 2) yield JSON.parse(await readFile(args[0], "utf8"));
  else
    for await (const entry of (await readBundle(args[1], args[2], args[0])).projects())
      yield entry.project;
}

let demande;
for await (const project of projects()) {
  demande = project.demandes.find((item) => item.identity.key === demandeKey);
  if (demande) break;
}
if (!demande) throw new Error(`No demande ${demandeKey} in this file`);
const proposal = porteurProposal(demande);
if (proposal === undefined) throw new Error(`${demandeKey} does not manage its porteur`);
console.log(JSON.stringify(proposal));
