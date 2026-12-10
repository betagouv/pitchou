import { disposableAccessDatabase } from "../../../apps/instructeur/tests/helpers/disposableAccessDatabase.ts";
import { connect, databaseClient, initialize } from "./connection.mjs";

// Verification only. The public importer still accepts only the declared local development target.
export async function disposableClient() {
  const fixture = await disposableAccessDatabase();
  return databaseClient(fixture.db, fixture.close);
}

export async function seedReviewer(client, email) {
  const [reviewer] = await client.trx("auth_user").insert({ email, active: true }).returning("id");
  await client.trx("auth_permission").insert(
    ["dossier:read", "dossier:instruct"].map((permission) => ({
      user_id: reviewer.id,
      permission,
    })),
  );
}

/**
 * Opens the rolled-back transaction of a verification script: with `--disposable`, on a random
 * database of the test server seeded with a synthetic reviewer; otherwise on the local development
 * database, for the reviewer whose email is the first argument.
 */
export async function openVerification(argv, disposableEmail) {
  const disposable = argv[0] === "--disposable";
  const email = disposable ? disposableEmail : argv[0];
  if (!email) throw new Error("Pass the local reviewer's email or --disposable");
  const client = disposable ? await disposableClient() : await connect(process.env);
  try {
    await client.begin();
    await initialize(client);
    if (disposable) await seedReviewer(client, email);
  } catch (error) {
    await client.end();
    throw error;
  }
  return { client, email, disposable };
}
