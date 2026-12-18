import type { Knex } from "knex";
import type {
  RapprochementCandidat,
  RapprochementDemande,
  RapprochementInfosOnagre,
  RapprochementProjet,
  RapprochementProjetResume,
} from "@pitchou/types/onagreRapprochement.ts";
import { directDatabaseConnection } from "../database.ts";
import { effectiveStatut, projetStatut } from "./rapprochement/statut.ts";

export { decideRapprochement, parseRapprochementDecision } from "./rapprochement/decision.ts";

type Database = Knex | Knex.Transaction;

export async function listRapprochementProjets(
  db: Database = directDatabaseConnection,
): Promise<RapprochementProjetResume[]> {
  const rows: {
    onagre_projet_id: string;
    nom: string;
    statuts: string[];
    lies: (number | null)[];
    departements: string[];
  }[] = await db("onagre_rapprochement_projet as p")
    .join("onagre_rapprochement_demande as d", "d.onagre_projet_id", "p.onagre_projet_id")
    .groupBy("p.onagre_projet_id", "p.nom")
    .orderBy([{ column: "p.nom" }, { column: "p.onagre_projet_id" }])
    .select(
      "p.onagre_projet_id",
      "p.nom",
      db.raw("array_agg(d.statut ORDER BY d.onagre_demande_id) AS statuts"),
      db.raw("array_agg(d.dossier_lie ORDER BY d.onagre_demande_id) AS lies"),
      db.raw(
        `array(SELECT DISTINCT jsonb_array_elements_text(x.infos -> 'departements')
          FROM onagre_rapprochement_demande x WHERE x.onagre_projet_id = p.onagre_projet_id
            AND jsonb_typeof(x.infos -> 'departements') = 'array'
          ORDER BY 1) AS departements`,
      ),
    );
  return rows.map((row) => ({
    onagreProjetId: row.onagre_projet_id,
    nom: row.nom,
    demandes: row.statuts.length,
    departements: row.departements,
    statut: projetStatut(
      row.statuts.map((statut, index) => effectiveStatut(statut, row.lies[index])),
    ),
  }));
}

export async function getRapprochementProjet(
  onagreProjetId: string,
  db: Database = directDatabaseConnection,
): Promise<RapprochementProjet | undefined> {
  const projet = await db("onagre_rapprochement_projet")
    .where({ onagre_projet_id: onagreProjetId })
    .first("onagre_projet_id", "nom", "code_projet");
  if (!projet) return undefined;
  const demandes = await listDemandes(onagreProjetId, db);
  return {
    onagreProjetId: projet.onagre_projet_id,
    nom: projet.nom,
    codeProjet: projet.code_projet,
    statut: projetStatut(demandes.map((demande) => demande.statut)),
    demandes,
    candidats: await listCandidats(onagreProjetId, db),
  };
}

async function listDemandes(onagreProjetId: string, db: Database): Promise<RapprochementDemande[]> {
  const rows = await db("onagre_rapprochement_demande as d")
    .leftJoin("auth_user as u", "u.id", "d.decide_par")
    .where("d.onagre_projet_id", onagreProjetId)
    .orderByRaw("d.date_depot NULLS LAST, d.onagre_demande_id")
    .select(
      "d.onagre_demande_id",
      "d.reference",
      "d.statut",
      "d.dossier_lie",
      "d.infos",
      db.raw("to_char(d.date_depot, 'YYYY-MM-DD') AS date_depot"),
      db.raw(
        "coalesce(nullif(trim(concat_ws(' ', u.first_names, u.last_name)), ''), u.email) AS decide_par",
      ),
      db.raw(
        `to_char(d.decide_le AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD"T"HH24:MI') AS decide_le`,
      ),
    );
  const names = await especeNames(
    rows.flatMap((row) => (row.infos as RapprochementInfosOnagre).especes ?? []),
    db,
  );
  return rows.map((row) => ({
    onagreDemandeId: row.onagre_demande_id,
    reference: row.reference,
    dateDepot: row.date_depot,
    statut: effectiveStatut(row.statut, row.dossier_lie),
    dossierLie: row.dossier_lie,
    decidePar: row.decide_par,
    decideLe: row.decide_le,
    infos: row.infos,
    especes: ((row.infos as RapprochementInfosOnagre).especes ?? []).map(
      (cdRef) => names.get(cdRef) ?? `TAXREF ${cdRef}`,
    ),
  }));
}

async function especeNames(cdRefs: string[], db: Database): Promise<Map<string, string>> {
  if (cdRefs.length === 0) return new Map();
  const rows: { cd_ref: string; nom: string }[] = await db("espece_taxref")
    .distinctOn("cd_ref")
    .whereIn("cd_ref", [...new Set(cdRefs)])
    .orderByRaw("cd_ref, cd_nom = cd_ref DESC, id")
    .select(
      "cd_ref",
      db.raw("nullif(concat_ws(' – ', nullif(nom_vern, ''), nullif(lb_nom, '')), '') AS nom"),
    );
  return new Map(rows.filter((row) => row.nom).map((row) => [row.cd_ref, row.nom]));
}

async function listCandidats(
  onagreProjetId: string,
  db: Database,
): Promise<RapprochementCandidat[]> {
  const rows = await db("onagre_rapprochement_candidat as c")
    .join("dossier as x", "x.id", "c.dossier")
    .where("c.onagre_projet_id", onagreProjetId)
    .orderBy("c.dossier")
    .select(
      "c.dossier",
      "c.raisons",
      "c.onagre_demande_ids",
      "x.name",
      "x.demarche_numerique_number",
      "x.onagre_demande_identifier",
      "x.primary_department",
      db.raw("to_char(x.depot_date, 'YYYY-MM-DD') AS depot_date"),
    );
  return rows.map((row) => ({
    dossierId: row.dossier,
    nom: row.name,
    demarcheNumeriqueNumber: row.demarche_numerique_number,
    reference: row.onagre_demande_identifier || null,
    departement: row.primary_department,
    dateDepot: row.depot_date,
    raisons: row.raisons,
    onagreDemandeIds: row.onagre_demande_ids,
  }));
}
