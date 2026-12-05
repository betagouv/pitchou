import type { Knex } from "knex";
import { dossierAccessSql } from "../../dossierRouting/access.ts";

export function eligibleCnpnSender(db: Knex.Transaction | Knex) {
  return db("auth_user as sender")
    .select("sender.id")
    .where("sender.id", db.ref("dossier_cnpn_email_sent_event.sent_by"))
    .whereRaw(
      "lower(btrim(sender.email)) = lower(btrim(dossier_cnpn_email_sent_event.sent_by_email))",
    )
    .whereRaw(
      `${dossierAccessSql("dossier_cnpn_email_sent_event.dossier", "sender.id")} IN ('complet', 'lecture_complete')`,
    );
}
