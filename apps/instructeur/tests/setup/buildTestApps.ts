import { execFileSync } from "node:child_process";
import { testServers } from "./testServers.ts";

const suite = process.argv[2];
if (suite !== "integration" && suite !== "e2e") throw new Error("Expected integration or e2e");

const { admin, instructeur } = testServers(suite);
const { HOME, PATH, COREPACK_HOME, COREPACK_ENABLE_NETWORK } = process.env;

// Keep deployment credentials from the shell and Just's dotenv loader out of both builds.
execFileSync(
  "corepack",
  ["pnpm", "--filter", "./apps/*", "exec", "vite", "build", "--mode", "backend-test"],
  {
    stdio: "inherit",
    env: {
      HOME,
      PATH,
      COREPACK_HOME,
      COREPACK_ENABLE_NETWORK,
      ORIGIN_ADMIN: admin.origin,
      ORIGIN_INSTRUCTEUR: instructeur.origin,
      PUBLIC_SITE_URL_ADMIN: admin.origin,
      PUBLIC_SITE_URL_PITCHOU: instructeur.origin,
    },
  },
);
