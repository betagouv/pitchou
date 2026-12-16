import type { Knex } from "knex";
import type { UserId } from "@pitchou/types/permissions.ts";
import type { DossiersListScope } from "@pitchou/types/dossierList.ts";
import { dossierAccessQuery } from "../access.ts";
import { orderPhaseEvents } from "../../phaseHistory.ts";
import { notificationDates } from "./relations.ts";
import { applyFilters, DEPOSIT_DATE_SQL } from "./filters.ts";
import { applySearch } from "./search.ts";
import type { ListParams } from "./params.ts";

export function scopedQuery(db: Knex, userId: UserId, scope: DossiersListScope) {
  const scoped = db("accessible_dossiers as access").select(
    "access.dossier as id",
    "access.access",
  );
  if (scope === "followed")
    scoped.whereExists(
      db("edge_personne_follows_dossier as own")
        .select(db.raw("1"))
        .whereRaw("own.dossier = access.dossier")
        .where("own.personne", userId),
    );
  return db
    .with("accessible_dossiers", dossierAccessQuery(userId, db))
    .withMaterialized("scoped_dossiers", scoped);
}

/** Every filter runs before the page is cut, one row per dossier. */
export function filteredQuery(
  db: Knex,
  userId: UserId,
  params: ListParams,
  scope: DossiersListScope,
) {
  const root = scopedQuery(db, userId, scope);
  const needsViewed = params.nouveaute === "oui" || params.nouveaute === "non";
  const hasDateRange = Boolean(params.dateStart || params.dateEnd);
  const needsNotification =
    params.sort === "lastModified" ||
    (hasDateRange && params.dateField === "lastModified") ||
    needsViewed;
  const needsPhase = params.phase.length > 0 || (hasDateRange && params.dateField === "phaseStart");
  if (needsNotification)
    root.withMaterialized("notification_dates", notificationDates(db, userId, needsViewed));
  if (needsPhase)
    root.withMaterialized(
      "latest_phase",
      db("evenement_phase_dossier")
        .distinctOn("dossier")
        .select("dossier", "phase", "timestamp")
        .whereIn("dossier", db("scoped_dossiers").select("id"))
        .orderBy("dossier")
        .modify(orderPhaseEvents),
    );
  const filtered = db("dossier as d")
    .join("scoped_dossiers as access", "access.id", "d.id")
    .leftJoin("edge_dossier__projet as member", "member.dossier", "d.id")
    .leftJoin("activite_label", (join) =>
      join
        .on("activite_label.label", "d.main_activite")
        .andOnVal("activite_label.needs_review", false),
    )
    .leftJoin("activite", "activite.code", "activite_label.activite_code")
    .select("d.id");
  if (needsNotification)
    filtered.leftJoin("notification_dates as notification", "notification.id", "d.id");
  if (needsPhase) filtered.leftJoin("latest_phase as phase", "phase.dossier", "d.id");
  if (scope !== "followed" && !params.france) filtered.whereNot("access.access", "lecture");
  if (params.sort === "lastModified") filtered.select("notification.updated_at as sort_date");
  else if (params.sort === "nextDueDate") filtered.select("d.next_due_date as sort_date");
  else filtered.select(db.raw(`${DEPOSIT_DATE_SQL} as sort_date`, [params.timeZone]));
  applyFilters(filtered, db, userId, params);
  const searched = applySearch(filtered, root, db, userId, params.terms);
  return root.withMaterialized("filtered_dossiers", searched);
}

export function pageQuery(db: Knex, userId: UserId, params: ListParams, scope: DossiersListScope) {
  const order = `sort_date ${params.order} nulls last, id asc`;
  return filteredQuery(db, userId, params, scope)
    .with(
      "counts",
      db.select(
        db.raw(`
      (select count(*) from filtered_dossiers)::integer as total,
      (select count(*) from scoped_dossiers)::integer as "scopeTotal"`),
      ),
    )
    .from("counts")
    .select("counts.*")
    .select(
      db.raw(`least(?, greatest(1, ceil(total::numeric / ?)))::integer as page`, [
        params.page,
        params.pageSize,
      ]),
    )
    .select(
      db.raw(
        `(select coalesce(jsonb_agg(to_jsonb(selected) order by ${order}), '[]'::jsonb)
      from (select id, sort_date from filtered_dossiers
        order by ${order} limit ? offset
          ((least(?, greatest(1, ceil(counts.total::numeric / ?))) - 1) * ?)) selected) as items`,
        [params.pageSize, params.page, params.pageSize, params.pageSize],
      ),
    );
}
