import type { Knex } from "knex";
import { directDatabaseConnection } from "../../database.ts";
import { withResolvedActivite } from "../activite.ts";
import type { DossierPhase } from "@pitchou/types/API_Pitchou.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type GroupeInstructeurs from "@pitchou/types/database/public/GroupeInstructeurs.ts";
import type { DossierSource } from "@pitchou/types/dossierSource.ts";
import {
  joinPorteurDeProjet,
  porteurDeProjetColumns,
  withPorteurDeProjet,
} from "../dossier/porteur.ts";
import type { PorteurDeProjet } from "@pitchou/types/porteurDeProjet.ts";
import { orderPhaseEvents } from "../phaseHistory.ts";

export type AdminDossierSummary = {
  id: DossierId;
  name: string | null;
  demarche_numerique_number: string | null;
  source: DossierSource;
  depot_date: Date | null;
  phase: DossierPhase | null;
  main_activite: string | null;
  activite_code: string | null;
  activite_label: string | null;
  porteur_de_projet: PorteurDeProjet | null;
  primary_department: string | null;
  groupe_name: string | null;
};
export type AdminDossierSortKey = "depot_date" | "name" | "phase";
export type ListAdminDossiersOptions = {
  page: number;
  pageSize: number;
  search?: string;
  phase?: DossierPhase;
  source?: "pitchou" | "dn" | "onagre" | "unknown";
  /** A departement code, or `null` for dossiers without a primary departement. */
  primaryDepartment?: string | null;
  /** A groupe id, or `null` for dossiers attached to no groupe. */
  groupe?: GroupeInstructeurs["id"] | null;
  sort?: AdminDossierSortKey;
  order?: "asc" | "desc";
};

function latestPhase(db: Knex.Transaction | Knex) {
  return db("evenement_phase_dossier")
    .distinctOn("dossier")
    .select(["dossier", "phase", "timestamp"])
    .orderBy("dossier", "asc")
    .modify(orderPhaseEvents)
    .as("latest_phase");
}
function withRelations(query: Knex.QueryBuilder, db: Knex.Transaction | Knex, needsPhase: boolean) {
  if (needsPhase) query.leftJoin(latestPhase(db), { "latest_phase.dossier": "dossier.id" });
  return (
    joinPorteurDeProjet(query)
      // Only reviewed labels resolve to an activity; labels pending review keep their raw display
      // through the fallback in `withResolvedActivite`.
      .leftJoin("activite_label", (join) =>
        join
          .on("activite_label.label", "dossier.main_activite")
          .andOnVal("activite_label.needs_review", false),
      )
      .leftJoin("activite", { "activite.code": "activite_label.activite_code" })
  );
}
function summaryColumns(db: Knex.Transaction | Knex, needsPhase: boolean) {
  return [
    "dossier.id",
    "dossier.name",
    "dossier.demarche_numerique_number",
    "dossier.source",
    "dossier.depot_date",
    "dossier.main_activite",
    "dossier.primary_department",
    "activite.code as activite_code",
    "activite.label as activite_label",
    needsPhase
      ? "latest_phase.phase as phase"
      : db("evenement_phase_dossier")
          .select("phase")
          .whereRaw("dossier = dossier.id")
          .modify(orderPhaseEvents)
          .limit(1)
          .as("phase"),
    ...porteurDeProjetColumns,
    db.raw(
      "(select string_agg(g.name, ', ' order by g.name) from edge_groupe_instructeurs__dossier e join groupe_instructeurs g on g.id = e.groupe_instructeurs where e.dossier = dossier.id) as groupe_name",
    ),
  ];
}
function filter(query: Knex.QueryBuilder, options: ListAdminDossiersOptions): void {
  const { search } = options;
  if (search)
    query.where(function () {
      this.whereILike("dossier.name", `%${search}%`)
        .orWhereILike("porteur_entreprise.legal_name", `%${search}%`)
        .orWhereILike("porteur_sans_siret.name", `%${search}%`)
        .orWhere("porteur_sans_siret.siren", search.replaceAll(/\s/gu, ""))
        .orWhereILike("porteur_pp.last_name", `%${search}%`)
        .orWhereILike("porteur_pp.first_names", `%${search}%`)
        .orWhere("porteur_entreprise.siret", search.replaceAll(/\s/gu, ""));
      // The DN number is a bigint: comparing it to a word would fail the whole query.
      if (/^\d+$/u.test(search)) this.orWhere("dossier.demarche_numerique_number", search);
    });
  if (options.phase) query.where("latest_phase.phase", options.phase);
  if (options.source === "pitchou") query.where("dossier.source", "pitchou");
  else if (options.source === "dn") query.where("dossier.source", "demarche_numerique");
  else if (options.source === "onagre") query.where("dossier.source", "onagre");
  else if (options.source === "unknown") query.where("dossier.source", "unknown");
  if (options.primaryDepartment === null) query.whereNull("dossier.primary_department");
  else if (options.primaryDepartment)
    query.where("dossier.primary_department", options.primaryDepartment);
  if (options.groupe !== undefined) filterByGroupe(query, options.groupe);
}

function filterByGroupe(query: Knex.QueryBuilder, groupe: GroupeInstructeurs["id"] | null): void {
  const groupeEdges = (edges: Knex.QueryBuilder) => {
    edges
      .select(1)
      .from("edge_groupe_instructeurs__dossier as groupe_edge")
      .whereRaw("?? = ??", ["groupe_edge.dossier", "dossier.id"]);
    if (groupe) edges.where("groupe_edge.groupe_instructeurs", groupe);
  };
  if (groupe === null) query.whereNotExists(groupeEdges);
  else query.whereExists(groupeEdges);
}

function orderResults(query: Knex.QueryBuilder, options: ListAdminDossiersOptions): void {
  const order = options.order === "asc" ? "asc" : "desc";
  switch (options.sort) {
    case "name":
      query.orderBy("dossier.name", order);
      break;
    case "phase":
      query.orderBy("latest_phase.phase", order);
      break;
    case "depot_date":
    default:
      query.orderBy("dossier.depot_date", order, "last");
  }
  // Stable tie-break, whatever the primary key.
  query.orderBy("dossier.id", "desc");
}

export async function listDossiersForAdmin(
  options: ListAdminDossiersOptions,
  db: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<{ dossiers: AdminDossierSummary[]; total: number }> {
  const page = Math.max(1, Math.trunc(options.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Math.trunc(options.pageSize) || 50));
  const matching = db("dossier");
  if (options.search) joinPorteurDeProjet(matching);
  if (options.phase) matching.leftJoin(latestPhase(db), { "latest_phase.dossier": "dossier.id" });
  filter(matching, options);
  const count = await matching.count<{ count: string }>({ count: "dossier.id" }).first();
  // A display-only phase needs just one indexed lookup per returned card.
  const needsPhase = Boolean(options.phase) || options.sort === "phase";
  const dossiers: AdminDossierSummary[] = await withRelations(db("dossier"), db, needsPhase)
    .modify((q) => filter(q, options))
    .select(summaryColumns(db, needsPhase))
    .modify((q) => orderResults(q, options))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return {
    dossiers: dossiers.map((dossier) => withResolvedActivite(withPorteurDeProjet(dossier))),
    total: Number(count?.count ?? 0),
  };
}

export function listGroupesInstructeursForAdmin(
  db: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<Pick<GroupeInstructeurs, "id" | "name" | "demarche_number" | "active">[]> {
  return db("groupe_instructeurs")
    .select(["id", "name", "demarche_number", "active"])
    .orderBy("name", "asc");
}

export async function listUnmatchedDossiersForAdmin(
  db: Knex.Transaction | Knex = directDatabaseConnection,
  requestedPage = 1,
) {
  const pageSize = 20;
  const unmatched = db("dossier as d").whereNotExists(
    db("edge_groupe_instructeurs__dossier as e")
      .select("e.dossier")
      .where("e.dossier", db.ref("d.id")),
  );
  const count = await unmatched.clone().count("* as total").first();
  const total = Number(count?.total);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pageCount, Math.max(1, Math.trunc(requestedPage) || 1));
  const items = await unmatched
    .select("d.id", "d.name", "d.primary_department")
    .orderBy("d.id")
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return { items, total, page, pageCount };
}
