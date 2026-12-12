import knexLib from "knex";
import config from "../knexfile.ts";

// Destructive: drops and recreates the public schema (all tables, data and
// migration history) and drops the Onagre import registry, which describes that
// data. Hard guard so this can NEVER run against production —
// it only proceeds when PUBLIC_PITCHOU_ENV is explicitly "staging".
if (process.env.PUBLIC_PITCHOU_ENV !== "staging") {
  console.error(
    `✗ wipe-schema refused: PUBLIC_PITCHOU_ENV is "${process.env.PUBLIC_PITCHOU_ENV ?? ""}", expected "staging"`,
  );
  process.exit(1);
}

const db = knexLib(config.staging);

try {
  await db.raw(
    "DROP SCHEMA public CASCADE; DROP SCHEMA IF EXISTS onagre_import CASCADE; CREATE SCHEMA public;",
  );
  console.log("✔ public and onagre_import schemas wiped");
} finally {
  await db.destroy();
}
