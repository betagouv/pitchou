import {
  projectsCreatingDossiers,
  reconcileProjects,
  reconciliationSource,
  reconciliationTargets,
} from "../local-import/reconciliation.mjs";
import { rapprochementRows } from "./rows.mjs";

const batchSize = 500;

/** The bundle projects the import refuses: not imported yet and with look-alike dossiers. */
async function refusedProjects(client, projects) {
  const waiting = [];
  let batch = [];
  const flush = async () => {
    // Keep only what the rows need: the bundle is too large to hold whole.
    for (const project of await projectsCreatingDossiers(client, batch))
      waiting.push({
        identity: project.identity,
        proposal: { name: project.proposal.name },
        demandes: project.demandes.map((d) => ({
          identity: d.identity,
          proposal: {
            dossier: d.proposal.dossier,
            porteur: d.proposal.porteur && {
              type: d.proposal.porteur.type,
              values: {
                first_names: d.proposal.porteur.values?.first_names,
                last_name: d.proposal.porteur.values?.last_name,
                legal_name: d.proposal.porteur.values?.legal_name,
                name: d.proposal.porteur.values?.name,
              },
            },
            speciesImpacts: d.proposal.speciesImpacts?.map((s) => ({
              values: { cd_ref: s.values?.cd_ref },
            })),
          },
          source: {
            relatedDemandes: d.source?.relatedDemandes,
            rows: { projet: d.source?.rows?.projet },
          },
        })),
      });
    batch = [];
  };
  for await (const entry of projects) {
    batch.push(entry.project);
    if (batch.length === batchSize) await flush();
  }
  if (batch.length > 0) await flush();
  const matches = reconcileProjects(
    waiting.map(reconciliationSource),
    await reconciliationTargets(client),
  );
  return waiting
    .map((project, index) => ({ project, candidates: matches[index].candidates }))
    .filter(({ candidates }) => candidates.length > 0)
    .map(({ project, candidates }) => rapprochementRows(project, candidates));
}

/**
 * Loads the refused projects of a bundle into the reconciliation tables, in the client's open
 * transaction. Reloading refreshes what the bundle says (names, Onagre infos, candidates) but
 * never changes a recorded decision.
 * A project refused only because of another project's demande has no candidate of its own: it is
 * not shown on the admin page and is listed in the summary for the technical team.
 */
export async function loadRapprochement(client, projects) {
  await client.query("SET LOCAL statement_timeout = '60s'");
  await client.query("SET LOCAL lock_timeout = '3s'");
  // Only the import lock: the admin write lock would block every Pitchou write meanwhile.
  await client.query("SELECT pg_advisory_xact_lock(27102026)");
  const all = await refusedProjects(client, projects);
  const refused = all.filter((rows) => rows.candidats.length > 0);
  let inserted = 0;
  for (const { projet, demandes: rows, candidats } of refused) {
    await client.query(
      `INSERT INTO onagre_rapprochement_projet (onagre_projet_id, nom, code_projet) VALUES ($1, $2, $3)
       ON CONFLICT (onagre_projet_id) DO UPDATE SET nom = EXCLUDED.nom, code_projet = EXCLUDED.code_projet`,
      [projet.onagre_projet_id, projet.nom, projet.code_projet],
    );
    await client.query(
      `DELETE FROM onagre_rapprochement_candidat WHERE onagre_projet_id = $1 AND NOT dossier = ANY($2::int[])`,
      [projet.onagre_projet_id, candidats.map((c) => c.dossier)],
    );
    for (const c of candidats)
      await client.query(
        `INSERT INTO onagre_rapprochement_candidat (onagre_projet_id, dossier, raisons, onagre_demande_ids)
         VALUES ($1, $2, $3, $4) ON CONFLICT (onagre_projet_id, dossier)
         DO UPDATE SET raisons = EXCLUDED.raisons, onagre_demande_ids = EXCLUDED.onagre_demande_ids`,
        [c.onagre_projet_id, c.dossier, c.raisons, c.onagre_demande_ids],
      );
    for (const d of rows) {
      // The decision columns are never updated: only what the bundle says is refreshed.
      // xmax is 0 only for a freshly inserted row.
      const { rows: written } = await client.query(
        `INSERT INTO onagre_rapprochement_demande
           (onagre_demande_id, onagre_projet_id, reference, date_depot, statut, dossier_lie, infos)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (onagre_demande_id) DO UPDATE
           SET reference = EXCLUDED.reference, date_depot = EXCLUDED.date_depot, infos = EXCLUDED.infos
         RETURNING xmax = 0 AS inserted`,
        [
          d.onagre_demande_id,
          d.onagre_projet_id,
          d.reference,
          d.date_depot,
          d.statut,
          d.dossier_lie,
          JSON.stringify(d.infos),
        ],
      );
      if (written[0].inserted) inserted += 1;
    }
  }
  return {
    projets: refused.length,
    demandes: refused.reduce((sum, rows) => sum + rows.demandes.length, 0),
    nouvellesDemandes: inserted,
    lieesParReference: refused.reduce(
      (sum, rows) => sum + rows.demandes.filter((d) => d.statut === "liee").length,
      0,
    ),
    sansCandidatPropre: all
      .filter((rows) => rows.candidats.length === 0)
      .map((rows) => rows.projet.onagre_projet_id),
  };
}
