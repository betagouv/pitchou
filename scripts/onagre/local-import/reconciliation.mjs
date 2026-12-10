import { createOnagreMatcher } from "../../../libs/server/src/onagre/reconciliation.ts";

export function reconciliationSource(project) {
  const rows = project.demandes.flatMap((d) => d.source?.rows?.projet ?? []);
  const original = rows.find((p) => p.projetid === project.identity.sourceId);
  const demandes = new Map();
  for (const d of project.demandes) {
    if (d.identity.sourceTable === "demandes")
      demandes.set(d.identity.sourceId, d.proposal.dossier.onagre_demande_identifier);
    for (const sibling of d.source?.relatedDemandes ?? [])
      if (sibling.code) demandes.set(sibling.id, sibling.code);
  }
  return {
    projectId: project.identity.sourceId,
    projectCode: original?.codeprojet ?? null,
    name: project.proposal.name,
    departments: [
      ...new Set(project.demandes.flatMap((d) => d.proposal.dossier.departments ?? [])),
    ],
    demandes: [...demandes].map(([id, code]) => ({ id, code })),
  };
}

export async function reconciliationTargets(client) {
  const identityExists = (
    await client.query("SELECT to_regclass('onagre_import.identity') IS NOT NULL AS exists")
  ).rows[0].exists;
  // Only this importer's stable identities establish ownership, never dossier.source alone.
  const excludeOwned = identityExists
    ? `WHERE NOT EXISTS (
        SELECT 1 FROM onagre_import.identity i
        WHERE i.table_name='dossier' AND i.target_id=d.id::text AND i.source_key=i.dossier_key
      )`
    : "";
  return (
    await client.query(`SELECT d.id,d.name,d.onagre_demande_identifier,d.departments,d.primary_department
      FROM public.dossier d ${excludeOwned} ORDER BY d.id`)
  ).rows;
}

export function reconcileProjects(sources, targets) {
  const match = createOnagreMatcher(targets);
  return sources.map((source) => ({
    projectId: source.projectId,
    projectName: source.name,
    candidates: match(source),
  }));
}

/** Projects with a demande that has no imported dossier yet: only they can create a duplicate. */
async function projectsCreatingDossiers(client, projects) {
  const keys = projects.flatMap((project) => project.demandes.map((d) => d.identity.key));
  const imported = new Set(
    (
      await client.query(
        `SELECT dossier_key FROM onagre_import.identity
         WHERE table_name='dossier' AND source_key=dossier_key AND dossier_key = ANY($1::text[])`,
        [keys],
      )
    ).rows.map((row) => row.dossier_key),
  );
  return projects.filter((project) => project.demandes.some((d) => !imported.has(d.identity.key)));
}

/**
 * Refuses the projects that would create a dossier while look-alike Pitchou dossiers exist.
 * Replaying already imported demandes is never blocked by a look-alike created since the import.
 */
export async function assertNoUnreviewedDuplicates(client, projects) {
  const creating = await projectsCreatingDossiers(client, projects);
  if (creating.length === 0) return;
  // Prevent a concurrent insertion/edit from invalidating the candidate check before commit.
  await client.query("LOCK TABLE public.dossier IN SHARE ROW EXCLUSIVE MODE");
  const targets = await reconciliationTargets(client);
  const match = createOnagreMatcher(targets);
  const conflicts = [];
  for (const project of creating) {
    const source = reconciliationSource(project);
    const candidates = match(source);
    if (candidates.length > 0)
      conflicts.push({ projectId: source.projectId, projectName: source.name, candidates });
  }
  if (conflicts.length > 0) {
    const error = new Error(
      `Existing Pitchou records require reconciliation for ${conflicts.length} Onagre project(s). No automatic adoption or merge.`,
    );
    error.reconciliation = conflicts;
    throw error;
  }
}
