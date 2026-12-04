// Moves Onagre notes already imported as instructor comments to onagre_dossier_note,
// without replaying the whole import. Rolls back unless --apply is given.
import { connect, initialize } from "./local-import/connection.mjs";
import { moveImportedComment } from "./local-import/notes.mjs";

const apply = process.argv.includes("--apply");
// Small transactions keep the deferred history triggers within the statement timeout.
const batchSize = 500;
const client = await connect(process.env);
let moved = 0;
try {
  await client.begin();
  const { rows } = await client.query(
    `SELECT dossier_key, source_key, last_fields FROM onagre_local_import.identity
     WHERE table_name='commentaire' ORDER BY dossier_key, source_key`,
  );
  await client.finish(false);
  for (let index = 0; index < rows.length; index += batchSize) {
    await client.begin();
    await initialize(client);
    for (const row of rows.slice(index, index + batchSize)) {
      const record = {
        table: "commentaire",
        sourceKey: row.source_key,
        values: { content: row.last_fields.content },
      };
      if (await moveImportedComment(client, row.dossier_key, record)) moved++;
    }
    await client.finish(apply);
  }
  console.log(JSON.stringify({ applied: apply, moved }));
} finally {
  await client.end();
}
