import type { Knex } from "knex";
import type { UserId } from "@pitchou/types/permissions.ts";
import type { DossiersListOptions, DossiersListScope } from "@pitchou/types/dossierList.ts";
import { departements } from "@pitchou/common/departements.ts";
import { scopedQuery } from "./query.ts";
import { jsonArraySql } from "./params.ts";

const officialCodes = new Set(departements.map(({ code }) => code));
const byCode = (a: string, b: string) => a.localeCompare(b, "fr", { numeric: true });

export async function loadOptions(
  db: Knex,
  userId: UserId,
  scope: DossiersListScope,
): Promise<DossiersListOptions> {
  const activityQuery = db
    .from("scoped_dossiers as access")
    .join("dossier as d", "d.id", "access.id")
    .leftJoin("activite_label as label", (join) =>
      join.on("label.label", "d.main_activite").andOnVal("label.needs_review", false),
    )
    .leftJoin("activite as a", "a.code", "label.activite_code")
    .distinct(db.raw("coalesce(a.code, 'autre') as code"))
    .select(
      db.raw(
        "case when coalesce(a.code, 'autre') = 'autre' then 'Autre' else coalesce(a.label, a.code) end as label",
      ),
    )
    .where(function () {
      this.whereNotNull("a.code").orWhereRaw("nullif(d.main_activite, '') is not null");
    });
  // Assignment territories include accessible dossiers that the user does not personally follow;
  // France entière also offers the unofficial codes of the dossiers it shows read-only.
  const departmentQuery = db("accessible_dossiers as access")
    .join("dossier as d", "d.id", "access.dossier")
    .joinRaw(
      `cross join lateral json_array_elements_text(${jsonArraySql("d.departments")}) as dep(code)`,
    )
    .select("dep.code", db.raw("bool_or(access.access <> 'lecture') as assigned"))
    .whereNotNull("dep.code")
    .groupBy("dep.code");
  const followerQuery = db
    .from("scoped_dossiers as access")
    .join("edge_personne_follows_dossier as f", "f.dossier", "access.id")
    .join("auth_user as u", "u.id", "f.personne")
    .distinct("u.email")
    .whereNotNull("u.email")
    .where(function () {
      this.whereNot("access.access", "lecture").orWhere("f.personne", userId);
    });
  // Share the access calculation between all three option sets, including the
  // departments outside the followed scope.
  const [{ activites, departments, followers }] = (await scopedQuery(db, userId, scope).select(
    db.raw("array(select row_to_json(a) from (?) a) as activites", [activityQuery]),
    db.raw("array(select row_to_json(d) from (?) d) as departments", [departmentQuery]),
    db.raw("array(select email from (?) f) as followers", [followerQuery]),
  )) as {
    activites: DossiersListOptions["activites"];
    departments: { code: string; assigned: boolean }[];
    followers: string[];
  }[];
  return {
    activites: activites.sort((a, b) =>
      a.code === "autre" ? 1 : b.code === "autre" ? -1 : a.label.localeCompare(b.label, "fr"),
    ),
    assignedDepartments: departments
      .filter(({ assigned }) => assigned)
      .map(({ code }) => code)
      .sort(byCode),
    unofficialDepartments: departments
      .map(({ code }) => code)
      .filter((code) => !officialCodes.has(code))
      .sort(byCode),
    instructeurs: followers.sort((a, b) => a.localeCompare(b, "fr")),
  };
}
