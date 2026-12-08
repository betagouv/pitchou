import { runSynchronization } from "./sync-demarche-numerique/run.ts";

const exitCode = await runSynchronization(process.argv.slice(2));
if (exitCode !== 0) process.exitCode = exitCode;
