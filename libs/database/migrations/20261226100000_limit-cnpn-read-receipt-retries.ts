import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.schema.alterTable("dossier_cnpn_email_sent_event", (table) => {
    table.timestamp("read_receipt_retry_until", { useTz: true }).nullable();
  });
  // Legacy openings have no reliable first attempt time. Keep any claim for a late confirmation.
  await db("dossier_cnpn_email_sent_event")
    .where({ status: "sent" })
    .whereNotNull("opened_at")
    .whereNull("read_receipt_sent_at")
    .update({ read_receipt_retry_until: db.fn.now() });

  // Older instances also claim with UPDATE ... RETURNING during a rolling deployment.
  // Skipping an expired claim prevents either version from starting another send.
  await db.raw(`
    CREATE FUNCTION limit_cnpn_read_receipt_retries() RETURNS trigger AS $$
    BEGIN
      IF OLD.read_receipt_retry_until IS NULL THEN
        NEW.read_receipt_retry_until := NEW.read_receipt_claimed_at + interval '25 minutes';
      ELSIF GREATEST(clock_timestamp(), NEW.read_receipt_claimed_at) >= OLD.read_receipt_retry_until THEN
        RETURN NULL;
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;

    CREATE TRIGGER limit_cnpn_read_receipt_retries
    BEFORE UPDATE OF read_receipt_claimed_at ON dossier_cnpn_email_sent_event
    FOR EACH ROW WHEN (NEW.read_receipt_claimed_at IS NOT NULL)
    EXECUTE FUNCTION limit_cnpn_read_receipt_retries();
  `);
}

export async function down(db: Knex) {
  await db.raw(`
    DROP TRIGGER limit_cnpn_read_receipt_retries ON dossier_cnpn_email_sent_event;
    DROP FUNCTION limit_cnpn_read_receipt_retries();
  `);
  await db.schema.alterTable("dossier_cnpn_email_sent_event", (table) => {
    table.dropColumn("read_receipt_retry_until");
  });
}
