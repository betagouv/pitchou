import type { default as Dossier, DossierMutator } from "@pitchou/types/database/public/Dossier.ts";
import type { EvenementPhaseDossierInitializer } from "@pitchou/types/database/public/EvenementPhaseDossier.ts";
import type { AuthUser as Personne } from "@pitchou/types/permissions.ts";
import type { Knex } from "knex";
import { directDatabaseConnection } from "../../database.ts";
import { lockDossierAccess, recalculateAssignments } from "../../dossierRouting.ts";
import { deleteDossiersWithPersonnesPhysiques } from "../personne_physique.ts";

export function deleteDossierByDSNumber(
  numbers: number[],
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
) {
  return databaseConnection.transaction((trx) =>
    deleteDossiersWithPersonnesPhysiques(
      trx("dossier")
        // DN returns the entire deletion history, including dossiers already removed.
        .whereRaw("demarche_numerique_number = ANY(?::bigint[])", [numbers])
        .where("source", "demarche_numerique"),
      trx,
    ),
  );
}

/**
 * The instruction fields whose historique label spans several columns. The form
 * only sends what changed, so labelling « ddep » or the consultation du public
 * needs the dossier's state as it was before the update, not just the update.
 */
export function getDossierInstructionState(
  id: Dossier["id"],
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<
  | Pick<
      Dossier,
      | "ddep_depot_date"
      | "ddep_required"
      | "er_mesures_sufficient"
      | "public_consultation_start_date"
      | "public_consultation_end_date"
    >
  | undefined
> {
  return databaseConnection("dossier")
    .select([
      "ddep_depot_date",
      "ddep_required",
      "er_mesures_sufficient",
      "public_consultation_start_date",
      "public_consultation_end_date",
    ])
    .where({ id })
    .first();
}

export type DossierUpdate = DossierMutator & {
  evenementsPhase?: EvenementPhaseDossierInitializer[];
};

export async function updateDossier(
  id: Dossier["id"],
  dossierParams: DossierUpdate,
  causePersonne: Personne["id"],
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<any> {
  if (!databaseConnection.isTransaction)
    return databaseConnection.transaction((trx) =>
      updateDossier(id, dossierParams, causePersonne, trx),
    );
  await lockDossierAccess(databaseConnection as Knex.Transaction);
  const { evenementsPhase, ...columns } = dossierParams;
  const phaseAdded = evenementsPhase
    ? await databaseConnection("evenement_phase_dossier").insert(
        evenementsPhase.map((event) => ({ ...event, caused_by_personne: causePersonne })),
      )
    : undefined;
  const updated =
    Object.keys(columns).length > 0
      ? await databaseConnection("dossier").where({ id }).update(columns)
      : undefined;
  if (
    ["primary_department", "communes", "main_activite"].some((key) => Object.hasOwn(columns, key))
  )
    await recalculateAssignments(databaseConnection as Knex.Transaction, { dossiers: [id] });
  return [phaseAdded, updated];
}
