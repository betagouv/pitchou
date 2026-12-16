import type { Knex } from "knex";
import type { UserId } from "@pitchou/types/permissions.ts";
import { DEMANDE_SCIENTIFIQUE_ACTIVITE_CODE } from "@pitchou/common/activiteCodes.ts";
import { directDatabaseConnection } from "../connection.ts";
import { orderPhaseEvents } from "../phaseHistory.ts";
import { dossierAccessQuery } from "./access.ts";
import { joinDossierActivite } from "./fullColumns.ts";

type Periods = {
  today: string;
  recentSince: Date;
};

type Counts = {
  total: number;
  controle: number;
  currentYear: number;
  previousYear: number;
  accompagnement: number;
  recent: number;
  recentNonScientific: number;
};

export async function getDossierStats(
  userId: UserId,
  periods: Periods,
  db: Knex = directDatabaseConnection,
): Promise<Counts> {
  const phase = db("evenement_phase_dossier")
    .distinctOn("dossier")
    .select("dossier", "phase")
    .orderBy("dossier")
    .modify(orderPhaseEvents);
  // A dossier can have several decisions in either year. Count it once per period.
  // Signature dates are calendar days. Never coerce them to the database session's timezone.
  const year = Number(periods.today.slice(0, 4));
  const decisions = db("decision_administrative")
    .select("dossier")
    .select(
      db.raw(
        `bool_or(signature_date between make_date(?, 1, 1) and ?::date) as current_year,
      bool_or(signature_date >= make_date(?, 1, 1) and signature_date < make_date(?, 1, 1)) as previous_year`,
        [year, periods.today, year - 1, year],
      ),
    )
    .groupBy("dossier");
  const dossiers = joinDossierActivite(db("dossier"))
    .whereIn("dossier.id", dossierAccessQuery(userId, db).clearSelect().select("dossier.id"))
    .leftJoin(phase.as("latest"), "latest.dossier", "dossier.id")
    .leftJoin(decisions.as("decisions"), "decisions.dossier", "dossier.id")
    .select("current_year", "previous_year")
    .select(
      db.raw(
        `latest.phase = 'Contrôle' as controle,
      coalesce(latest.phase, 'Accompagnement amont') = 'Accompagnement amont' as accompagnement,
      dossier.depot_date > ? as recent, activite.code is distinct from ? as non_scientific`,
        [periods.recentSince, DEMANDE_SCIENTIFIQUE_ACTIVITE_CODE],
      ),
    );
  const [counts] = await db(dossiers.as("visible")).select<Counts[]>(
    db.raw(`
    count(*)::int as total,
    count(*) filter (where controle)::int as controle,
    count(*) filter (where controle and current_year)::int as "currentYear",
    count(*) filter (where controle and previous_year)::int as "previousYear",
    count(*) filter (where accompagnement)::int as accompagnement,
    count(*) filter (where accompagnement and recent)::int as recent,
    count(*) filter (where accompagnement and recent and non_scientific)::int as "recentNonScientific"
  `),
  );
  return counts;
}
