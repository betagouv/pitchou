import { columnNames, relation, tables } from "./catalog.ts";
import { TransferRefusal, type Connection } from "./connection.ts";

export async function databaseIdentity(db: Connection) {
  const { rows } = await db.query<{
    database: string;
    oid: string;
    started: string;
    address: string | null;
    port: string | null;
  }>(`select current_database() as database, oid::text,
      pg_postmaster_start_time()::text as started,
      inet_server_addr()::text as address, inet_server_port()::text as port
    from pg_database where datname = current_database()`);
  return rows[0];
}

export function assertDistinct(
  source: Awaited<ReturnType<typeof databaseIdentity>>,
  target: Awaited<ReturnType<typeof databaseIdentity>>,
) {
  const sameDatabase = source.database === target.database;
  const sameCluster = source.oid === target.oid && source.started === target.started;
  const sameAddress =
    source.address !== null && source.address === target.address && source.port === target.port;
  if (sameDatabase && (sameCluster || sameAddress))
    throw new TransferRefusal("Source and target SQL identities refer to the same database.");
}

interface Column {
  table_name: string;
  column_name: string;
  udt_name: string;
  is_nullable: string;
  is_generated: string;
  is_identity: string;
}

async function schema(db: Connection) {
  const { rows } = await db.query<Column>(
    `select table_name, column_name, udt_name,
    is_nullable, is_generated, is_identity from information_schema.columns
    where table_schema = 'public' and table_name = any($1::text[])
    order by table_name, column_name`,
    [tables.map((table) => table.name)],
  );
  for (const table of tables) {
    const actual = rows.filter((row) => row.table_name === table.name);
    const expected = columnNames(table).sort();
    if (JSON.stringify(actual.map((row) => row.column_name)) !== JSON.stringify(expected))
      throw new TransferRefusal(`Unexpected or missing preparation columns in ${table.name}.`);
    if (actual.some((row) => row.is_generated !== "NEVER" || row.is_identity !== "NO"))
      throw new TransferRefusal(`Unsupported generated columns in ${table.name}.`);
  }
  const relations = await db.query<{ relname: string; relkind: string; relrowsecurity: boolean }>(
    `select relname, relkind, relrowsecurity from pg_class
     where relnamespace = 'public'::regnamespace and left(relname, 7) = 'onagre_'`,
  );
  const allowed = new Set(tables.map((table) => table.name));
  for (const row of relations.rows.filter((row) =>
    ["r", "p", "v", "m", "f"].includes(row.relkind),
  )) {
    if (!allowed.has(row.relname) || row.relkind !== "r" || row.relrowsecurity)
      throw new TransferRefusal(
        "Unrecognized Onagre relation, partitioning or row security. Update the transfer allowlist first.",
      );
  }
  const constraints = await db.query<{ definition: string }>(
    `select
    c.conrelid::regclass::text || ':' || pg_get_constraintdef(c.oid) as definition
    from pg_constraint c where c.conrelid = any($1::regclass[]) order by definition`,
    [tables.map((table) => `public.${table.name}`)],
  );
  return JSON.stringify({ rows, constraints: constraints.rows });
}

export async function assertSchemas(source: Connection, target: Connection) {
  const sourceSchema = await schema(source);
  if (sourceSchema !== (await schema(target)))
    throw new TransferRefusal(
      "Source and target preparation schemas differ. Apply the same migrations first.",
    );
  const { rows } = await target.query(
    `select 1 from pg_trigger t
    where not t.tgisinternal and t.tgenabled <> 'D'
      and t.tgrelid = any($1::regclass[]) limit 1`,
    [tables.map((table) => `public.${table.name}`)],
  );
  if (rows.length > 0)
    throw new TransferRefusal("Target preparation tables have unexpected user triggers.");
}

export async function assertEmptyTarget(target: Connection) {
  for (const table of tables) {
    const { rows } = await target.query(`select 1 from ${relation(table.name)} limit 1`);
    if (rows.length > 0)
      throw new TransferRefusal(
        `Target ${table.name} is nonempty. Replays and overwrites are refused.`,
      );
  }
}
