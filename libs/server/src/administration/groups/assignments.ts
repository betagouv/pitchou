import { parseAccessLevel } from "@pitchou/common/groupRouting.ts";
import { GROUP_DOSSIERS_PAGE_SIZE } from "@pitchou/types/groupRouting.ts";
import type {
  AccessLevel,
  AssignmentMode,
  GroupAssignment,
  GroupDossiersPage,
  GroupRule,
} from "@pitchou/types/groupRouting.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import type { Knex } from "knex";
import { directDatabaseConnection as db } from "../../database/connection.ts";
import { recalculateAssignments } from "../../dossierRouting.ts";
import { groupAccessSql, groupMatchesSql, ruleMatchesSql } from "../../dossierRouting/sql.ts";
import { writeGroupOverride } from "../../dossierRouting/overrides.ts";
import { requireGroupManager } from "./access.ts";

export async function listGroupDossiers(
  groupId: string,
  requestedPage: number,
  database: Knex = db,
): Promise<GroupDossiersPage> {
  async function read(trx: Knex.Transaction) {
    const pageSize = GROUP_DOSSIERS_PAGE_SIZE;
    const assignments = trx("edge_groupe_instructeurs__dossier as e").where(
      "e.groupe_instructeurs",
      groupId,
    );
    const count = await assignments.clone().count("* as total").first();
    const total = Number(count?.total);
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(pageCount, Math.max(1, Math.trunc(requestedPage) || 1));
    const dossiers = await assignments
      .join("dossier as d", "d.id", "e.dossier")
      .select("d.id", "d.name", "e.access_level as accessLevel")
      .orderBy("d.id", "desc")
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    return { dossiers, total, page, pageCount, pageSize };
  }
  if (database.isTransaction) return read(database as Knex.Transaction);
  return database.transaction(read, { readOnly: true, isolationLevel: "repeatable read" });
}

export async function listDossierAssignments(
  dossierId: number,
  database: Knex | Knex.Transaction = db,
): Promise<GroupAssignment[]> {
  const dossier = await database("dossier").where({ id: dossierId }).first();
  if (!dossier) throw new TypeError("Dossier introuvable");
  const groups = await database("groupe_instructeurs as g")
    .joinRaw("CROSS JOIN dossier d")
    .where("d.id", dossierId)
    .leftJoin("dossier_group_override as o", (join) =>
      join.on("o.groupe_instructeurs", "g.id").andOn("o.dossier", "d.id"),
    )
    .select("g.id", "g.name", "g.active", "o.mode", "o.access_level as manualAccessLevel")
    .select(database.raw(`${groupMatchesSql()} as automatic, ${groupAccessSql()} as "accessLevel"`))
    .orderBy("g.name");
  const rules = await database("group_routing_rule as r")
    .select("r.*")
    .joinRaw("CROSS JOIN dossier d")
    .where("d.id", dossierId)
    .whereRaw(ruleMatchesSql());
  const departments = await database("groupe_departement").where(
    "department",
    dossier.primary_department,
  );
  return groups.map((group) => ({
    ...group,
    assigned: group.accessLevel !== null,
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
    await writeGroupOverride(trx, actor, dossierId, groupId, mode, accessLevel);
    await recalculateAssignments(trx, { dossiers: [dossierId] });
    return listDossierAssignments(dossierId, trx);
  });
}
