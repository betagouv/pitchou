import { parseAccessLevel } from "@pitchou/common/groupRouting.ts";
import type {
  AccessLevel,
  AssignmentMode,
  GroupAssignment,
  GroupRule,
} from "@pitchou/types/groupRouting.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import type { Knex } from "knex";
import { directDatabaseConnection as db } from "../../database/connection.ts";
import { recalculateAssignments } from "../../dossierRouting.ts";
import { groupAccessSql, groupMatchesSql, ruleMatchesSql } from "../../dossierRouting/sql.ts";
import { audit } from "../audit.ts";
import { requireGroupManager } from "./access.ts";

export async function listDossierAssignments(
  dossierId: number,
  database: Knex | Knex.Transaction = db,
): Promise<GroupAssignment[]> {
  const dossier = await database("dossier").where({ id: dossierId }).first();
  if (!dossier) throw new TypeError("Dossier introuvable");
  const groups = await database("groupe_instructeurs as g")
    .leftJoin("dossier_group_override as o", (join) =>
      join.on("o.groupe_instructeurs", "g.id").andOnVal("o.dossier", dossierId),
    )
    .select("g.id", "g.name", "g.active", "o.mode", "o.access_level as manualAccessLevel")
    .select(
      database.raw(
        ` ${groupMatchesSql()} as automatic, ${groupAccessSql()} IS NOT NULL as assigned, ${groupAccessSql()} as "accessLevel"`,
      ),
    )
    .joinRaw("CROSS JOIN dossier d")
    .where("d.id", dossierId)
    .orderBy("g.name");
  const rules = await database("group_routing_rule as r")
    .select("r.*")
    .joinRaw("CROSS JOIN dossier d")
    .where("d.id", dossierId)
    .whereRaw(ruleMatchesSql());
  const departments = await database("groupe_departement").where({
    department: dossier.primary_department ?? "",
  });
  return groups.map((group) => ({
    ...group,
    mode: group.mode ?? "auto",
    manualAccessLevel: group.manualAccessLevel ?? "instruct",
    departments: departments
      .filter((d) => d.groupe_instructeurs === group.id)
      .map((d) => d.department),
    rules: rules
      .filter((r) => r.groupe_instructeurs === group.id)
      .map(
        ({ departments, communes, activites, access_level }) =>
          ({ departments, communes, activites, accessLevel: access_level }) as GroupRule,
      ),
  })) as GroupAssignment[];
}

export async function saveDossierAssignment(
  actor: UserId,
  dossierId: number,
  groupId: string,
  mode: AssignmentMode,
  accessLevel: AccessLevel = "instruct",
  database: Knex = db,
) {
  if (!["auto", "include", "exclude"].includes(mode)) throw new TypeError("Affectation invalide");
  parseAccessLevel(accessLevel);
  return database.transaction(async (trx) => {
    await trx.raw("select pg_advisory_xact_lock(2105102026)");
    await requireGroupManager(trx, actor);
    if (!(await trx("dossier").where({ id: dossierId }).first()))
      throw new TypeError("Dossier introuvable");
    if (!(await trx("groupe_instructeurs").where({ id: groupId }).first()))
      throw new TypeError("Groupe introuvable");
    const key = { dossier: dossierId, groupe_instructeurs: groupId };
    const before = await trx("dossier_group_override").where(key).first();
    if (mode === "auto") await trx("dossier_group_override").where(key).delete();
    else
      await trx("dossier_group_override")
        .insert({ ...key, mode, access_level: accessLevel })
        .onConflict(["groupe_instructeurs", "dossier"])
        .merge();
    await recalculateAssignments(trx, { dossiers: [dossierId] });
    await audit(trx, actor, "dossier_assignment_saved", {
      ...key,
      before: before ?? { mode: "auto" },
      after: mode === "auto" ? { mode } : { mode, access_level: accessLevel },
    });
    return listDossierAssignments(dossierId, trx);
  });
}
