import type { Knex } from "knex";
import type { ExportDossier, ExportEspece } from "@pitchou/types/dossierExport.ts";
import type Dossier from "@pitchou/types/database/public/Dossier.ts";
import type Prescription from "@pitchou/types/database/public/Prescription.ts";
import type Controle from "@pitchou/types/database/public/Controle.ts";
import { joinDossierIdentities } from "../fullColumns.ts";
import { orderPhaseEvents } from "../../phaseHistory.ts";

export function exportDossiersQuery(
  ids: Knex.QueryBuilder,
  trx: Knex.Transaction,
): Promise<
  Omit<ExportDossier, "followers" | "especes" | "avis" | "decisions" | "prescriptions">[]
> {
  return joinDossierIdentities(
    trx("dossier").select([
      "dossier.id",
      "demarche_numerique_number",
      "dossier.name",
      "depot_date",
      trx.raw(
        "CASE WHEN dossier.source = 'onagre' THEN ddep_depot_date ELSE NULL END AS ddep_depot_date",
      ),
      "main_activite",
      "activite.label as activite_label",
      "primary_department",
      "communes",
      "departments",
      "regions",
      "location_scope",
      "porteur_pp.last_name as demandeur_personne_physique_last_name",
      "porteur_pp.first_names as demandeur_personne_physique_first_names",
      "porteur_entreprise.legal_name as demandeur_personne_morale_legal_name",
      "porteur_entreprise.siret as demandeur_personne_morale_siret",
      trx.raw(`case when porteur_sans_siret.id is null then null else
        (to_jsonb(porteur_sans_siret) - 'id') || jsonb_build_object('type', 'personne_morale_sans_siret')
        end as personne_morale_sans_siret`),
      "linked_to_ae_regime",
      "ddep_required",
      "er_mesures_sufficient",
      "enjeu",
    ]),
  )
    .select(
      trx.raw("coalesce((?), 'Accompagnement amont') as phase", [
        trx("evenement_phase_dossier")
          .select("phase")
          .where("evenement_phase_dossier.dossier", trx.ref("dossier.id"))
          .modify(orderPhaseEvents)
          .limit(1),
      ]),
    )
    .whereIn("dossier.id", ids.clone())
    .orderBy("dossier.id");
}

export async function exportRelationsQueries(ids: Knex.QueryBuilder, trx: Knex.Transaction) {
  const followers = await trx("edge_personne_follows_dossier")
    .select<{ dossier: Dossier["id"]; email: string }[]>("dossier", "personne.email")
    .join("auth_user as personne", "personne.id", "edge_personne_follows_dossier.personne")
    .whereIn("dossier", ids.clone())
    .whereNotNull("personne.email");
  // Transfer the names and flags once per species, even if thousands of dossiers share it.
  const impacts = trx("impact_espece")
    .select("cd_ref", trx.raw("array_agg(distinct dossier) as dossiers"))
    .whereIn("dossier", ids.clone())
    .groupBy("cd_ref");
  const especes = await trx(impacts.as("impact"))
    .select<(ExportEspece & { dossiers: Dossier["id"][] })[]>(
      "impact.dossiers",
      "impact.cd_ref",
      "noms_vernaculaires",
      "noms_scientifiques",
      "espece_cnpn",
      "espece_ministerielle",
    )
    .leftJoin("espece_protegee", "espece_protegee.cd_ref", "impact.cd_ref");
  const avis = await trx("avis_expert")
    .select<(ExportDossier["avis"][number] & { dossier: Dossier["id"] })[]>(
      "dossier",
      "expert",
      "saisine_date",
      "saisine_fichier",
      "avis_date",
      "avis_fichier",
      "avis",
    )
    .whereIn("dossier", ids.clone());
  const decisions = await trx("decision_administrative")
    .select<(ExportDossier["decisions"][number] & { dossier: Dossier["id"] })[]>(
      "dossier",
      "number",
      "type",
      "signature_date",
    )
    .whereIn("dossier", ids.clone())
    .orderBy("signature_date")
    .orderBy("id");
  const prescriptions = await trx("prescription")
    .select<{ id: Prescription["id"]; dossier: Dossier["id"] }[]>(
      "prescription.id",
      "decision_administrative.dossier",
    )
    .join(
      "decision_administrative",
      "decision_administrative.id",
      "prescription.decision_administrative",
    )
    .whereIn("decision_administrative.dossier", ids.clone());
  const controles = await trx("controle")
    .select<Pick<Controle, "prescription" | "controle_date" | "result">[]>(
      "controle.prescription",
      "controle_date",
      "result",
    )
    .join("prescription", "prescription.id", "controle.prescription")
    .join(
      "decision_administrative",
      "decision_administrative.id",
      "prescription.decision_administrative",
    )
    .whereIn("decision_administrative.dossier", ids.clone())
    .orderBy("controle.id");
  return { followers, especes, avis, decisions, prescriptions, controles };
}
