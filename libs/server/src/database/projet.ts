import type { Knex } from "knex";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import type { DossierWorkspace } from "@pitchou/types/projet.ts";
import { dossierAccessQuery } from "./dossier/access.ts";
import { orderPhaseEvents } from "./phaseHistory.ts";
import { directDatabaseConnection } from "./connection.ts";

export async function getDossierWorkspace(
  dossierId: DossierId,
  userId: UserId,
  db: Knex = directDatabaseConnection,
): Promise<DossierWorkspace | undefined> {
  return db.transaction(
    async (trx) => {
      const linked = await trx("edge_dossier__projet")
        .whereIn(
          "projet",
          trx("edge_dossier__projet").select("projet").where({ dossier: dossierId }),
        )
        .pluck<DossierId[]>("dossier");
      const ids = linked.length > 0 ? linked : [dossierId];
      const dossiers = await trx("dossier as d")
        .join(dossierAccessQuery(userId, trx, ids).as("access"), "access.dossier", "d.id")
        .leftJoin("edge_dossier__projet as m", "m.dossier", "d.id")
        .select("d.id", trx.raw("coalesce(m.label, d.name, 'Demande') as label"))
        .select(
          trx("evenement_phase_dossier")
            .select("phase")
            .whereRaw("dossier = d.id")
            .modify(orderPhaseEvents)
            .limit(1)
            .as("phase"),
        )
        .orderBy("d.id");
      if (!dossiers.some(({ id }) => id === dossierId)) return undefined;
      return {
        dossiers: dossiers.map((dossier) => ({
          ...dossier,
          phase: dossier.phase ?? "Accompagnement amont",
        })),
      };
    },
    { isolationLevel: "repeatable read", readOnly: true },
  );
}
