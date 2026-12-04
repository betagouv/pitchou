import type { Knex } from "knex";
export async function loadHistory(connection: Knex) {
  const history: {
    id: number;
    mapping_key: string;
    actor_id: number;
    created_at: Date;
    after: { version: number; rule: string; target?: string };
  }[] = await connection("onagre_mapping_revision")
    .select("id", "mapping_key", "actor_id", "created_at", "after")
    .orderBy("id", "desc")
    .limit(30);
  return history;
}
