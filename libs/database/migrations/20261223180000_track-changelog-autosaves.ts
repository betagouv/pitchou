import type { Knex } from "knex";

export async function up(knex: Knex) {
  await knex.schema.createTable("changelog_autosave", (table) => {
    table.integer("changelog_id").notNullable().references("changelog.id").onDelete("CASCADE");
    table.uuid("editor_id").notNullable();
    table.text("session_id").notNullable().references("session.id").onDelete("CASCADE");
    table.integer("sequence").notNullable();
    table.primary(["changelog_id", "editor_id", "session_id"]);
    table.index("session_id");
  });
}

export async function down(knex: Knex) {
  await knex.schema.dropTable("changelog_autosave");
}
