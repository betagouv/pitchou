import type { Knex } from "knex";
import type { UserId } from "@pitchou/types/permissions.ts";
import type { DossiersExportScope, ExportDossier } from "@pitchou/types/dossierExport.ts";
import { directDatabaseConnection } from "../../database.ts";
import { getUserById } from "../personne.ts";
import { dossierAccessQuery } from "./access.ts";
import { exportDossiersQuery, exportRelationsQueries } from "./export/queries.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import { isOfficialAvisExpert } from "@pitchou/common/avisExpert.ts";

function groupBy<T, K>(values: T[], key: (value: T) => K): Map<K, T[]> {
  const result = new Map<K, T[]>();
  for (const value of values) {
    const k = key(value);
    const group = result.get(k) ?? [];
    group.push(value);
    result.set(k, group);
  }
  return result;
}

export async function getDossiersForExport(
  userId: UserId,
  scope: DossiersExportScope,
  selectedIds: DossierId[],
  db: Knex = directDatabaseConnection,
): Promise<ExportDossier[] | undefined> {
  return db.transaction(
    async (trx) => {
      const personne = await getUserById(userId, trx);
      if (!personne) return;
      const ids = trx("dossier")
        .select("dossier.id")
        .join(
          dossierAccessQuery(userId, trx).as("dossier_access"),
          "dossier_access.dossier",
          "dossier.id",
        )
        // One array parameter: a filtered export can select more ids than a query has parameters.
        .whereRaw("dossier.id = any(?::integer[])", [selectedIds]);
      if (scope === "service") ids.whereNot("dossier_access.access", "lecture");
      if (scope === "followed") {
        ids.whereExists(
          trx("edge_personne_follows_dossier")
            .select("dossier")
            .whereRaw("edge_personne_follows_dossier.dossier = dossier.id")
            .where("personne", personne.id),
        );
      }
      const accessRows = await trx(dossierAccessQuery(userId, trx).as("access")).select(
        "dossier",
        "access",
      );
      const restrictedIds = new Set(
        accessRows.filter(({ access }) => access === "lecture").map(({ dossier }) => dossier),
      );
      const dossiers = await exportDossiersQuery(ids, trx);
      const relations = await exportRelationsQueries(ids, trx);
      const followers = groupBy(relations.followers, (row) => row.dossier);
      const especes = groupBy(relations.especes, (row) => row.dossier);
      const avis = groupBy(relations.avis, (row) => row.dossier);
      const decisions = groupBy(relations.decisions, (row) => row.dossier);
      const prescriptions = groupBy(relations.prescriptions, (row) => row.dossier);
      const controles = groupBy(relations.controles, (row) => row.prescription);
      return dossiers.map((dossier) => ({
        ...dossier,
        readOnly: scope === "france" || restrictedIds.has(dossier.id),
        followers:
          scope === "france" || restrictedIds.has(dossier.id)
            ? []
            : (followers.get(dossier.id) ?? []).map(({ email }) => email),
        especes: especes.get(dossier.id) ?? [],
        avis:
          scope === "france" || restrictedIds.has(dossier.id)
            ? (avis.get(dossier.id) ?? [])
                .filter(({ expert }) => isOfficialAvisExpert(expert))
                .map((entry) => ({ ...entry, saisine_date: null, saisine_fichier: null }))
            : (avis.get(dossier.id) ?? []),
        decisions: decisions.get(dossier.id) ?? [],
        prescriptions:
          scope === "france" || restrictedIds.has(dossier.id)
            ? []
            : (prescriptions.get(dossier.id) ?? []).map(({ id }) => ({
                controles: controles.get(id) ?? [],
              })),
      }));
    },
    { readOnly: true, isolationLevel: "repeatable read" },
  );
}
