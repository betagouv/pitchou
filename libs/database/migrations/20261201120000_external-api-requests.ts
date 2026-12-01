import type { Knex } from "knex";

export async function up(db: Knex) {
  // Keep the request history independent of the lifetime of its keys and objects.
  await db.raw(`
    CREATE TABLE external_api_request (
      request_id uuid PRIMARY KEY,
      requested_at timestamptz NOT NULL,
      method text NOT NULL,
      endpoint text,
      status smallint NOT NULL CHECK (status BETWEEN 100 AND 599),
      duration_ms integer NOT NULL CHECK (duration_ms >= 0),
      user_id integer,
      client_id text,
      key_id uuid,
      dossier_id integer,
      groupe_id uuid,
      file_id uuid,
      CHECK (num_nonnulls(user_id, client_id) <= 1),
      CHECK (key_id IS NULL OR num_nonnulls(user_id, client_id) = 1)
    );
    CREATE INDEX ON external_api_request (requested_at);
  `);
}

export async function down(db: Knex) {
  await db.schema.dropTable("external_api_request");
}
