import { validateSample } from "./validation.mjs";
import { onagreDemandeName } from "../../../libs/common/src/onagre/demandeName.ts";
import { writeRecord } from "./writer.mjs";
import { writeActors } from "./actors.mjs";
import { writePhase } from "./phase.mjs";
import { validateSpeciesReferences, writeSpecies } from "./species.mjs";
import { validateProjects } from "./projects.mjs";
import { writeProject, writeMembership } from "./grouping.mjs";
import { getReviewer, grantLocalReview, finalizeRouting } from "./routing.mjs";
import { lockDossierAccess } from "../../../libs/server/src/dossierRouting.ts";
import { assertNoUnreviewedDuplicates } from "./reconciliation.mjs";
import { prepareReviewedLocation } from "./locations.mjs";
import { writeAttachments } from "./attachments.mjs";
import { derivedDepotDate } from "./depot.mjs";
import { projetRow, rawText } from "./actors/source.mjs";
import { serviceCoordinateurDau } from "./serviceGroups.mjs";
import { creatorRecords, moveImportedComment, relatedRecordTarget } from "./notes.mjs";

export async function importSamples(client, projects, reviewerEmail, options = {}) {
  validateProjects(projects);
  await lockDossierAccess(client.trx);
  await assertNoUnreviewedDuplicates(client, projects);
  const reviewer =
    reviewerEmail === undefined ? undefined : await getReviewer(client, reviewerEmail);
  const report = [];
  for (const project of projects) {
    const samples = project.demandes.map(prepareReviewedLocation);
    const group = await writeProject(client, project);
    const demandes = await importDemandes(
      client,
      samples,
      reviewer,
      options,
      project.proposal.name,
    );
    for (let index = 0; index < demandes.length; index++) {
      const demande = demandes[index];
      const member = await writeMembership(
        client,
        samples[index],
        demande.dossierId,
        group.targetId,
      );
      demande.outcomes.push(member);
      demande.retainedRemovedRecords = demande.retainedRemovedRecords.filter(
        (key) => key !== member.sourceKey,
      );
      demande.projectId = group.targetId;
      demande.projectKey = project.identity.key;
      demande.projectOutcome = group;
      report.push(demande);
    }
  }
  const samples = new Map(
    projects.flatMap((project) => project.demandes.map((d) => [d.identity.key, d])),
  );
  const imported = report.filter((item) => item.dossierId);
  const groupOutcomes = await finalizeRouting(
    client,
    imported.map((item) => ({ dossierId: item.dossierId, sample: samples.get(item.sourceKey) })),
    reviewer,
  );
  for (const outcome of groupOutcomes) {
    const item = imported.find((entry) => entry.dossierId === outcome.dossierId);
    if (outcome.status === "created") item.outcomes.push(outcome);
    else item.serviceGroup = outcome;
  }
  return report;
}

async function importDemandes(client, samples, reviewer, options, projectName) {
  const keys = new Set();
  for (const sample of samples) {
    validateSample(sample);
    if (keys.has(sample.identity.key)) throw new Error("Repeated dossier identity");
    keys.add(sample.identity.key);
  }
  const report = [];
  for (const sample of samples) {
    const key = sample.identity.key;
    const fields = await prepareDossier(client, sample, projectName);
    if (sample.proposal.speciesImpacts?.length)
      await validateSpeciesReferences(client, sample.proposal.speciesImpacts);
    const dossier = await writeRecord(client, key, key, "dossier", fields, {});
    // Historical Onagre dossiers are not new arrivals: drop the insert trigger's marker.
    await client.query("DELETE FROM notification_arrival WHERE dossier=$1", [
      Number(dossier.targetId),
    ]);
    const outcomes = [dossier],
      targets = new Map([[key, dossier.targetId]]);
    for (const result of await writeActors(client, sample, Number(dossier.targetId))) {
      outcomes.push(result);
      targets.set(result.sourceKey, result.targetId);
    }
    if (sample.proposal.speciesImpacts !== undefined)
      for (const result of await writeSpecies(client, sample, Number(dossier.targetId))) {
        outcomes.push(result);
        targets.set(result.sourceKey, result.targetId);
      }
    outcomes.push(...(await writeRelatedRecords(client, sample, dossier.targetId, targets)));
    const attachments = await writeAttachments(client, sample, Number(dossier.targetId), options);
    for (const result of attachments.outcomes) {
      targets.set(result.sourceKey, result.targetId);
      outcomes.push(result);
    }
    for (const sourceId of attachments.ids.keys())
      targets.set(`onagre-national:piecesjointes:${sourceId}:attachment`, true);
    // A linked piece keeps its file entries (`…:file:<sha256>`) when replayed without a manifest.
    const linkedFile = (sourceKey) => {
      const [, table, sourceId, kind] = sourceKey.split(":");
      return table === "piecesjointes" && kind === "file" && attachments.ids.has(sourceId);
    };
    if (reviewer) await grantLocalReview(client, key, Number(dossier.targetId), reviewer.id);
    const stale = (
      await client.query(
        "SELECT source_key FROM onagre_import.identity WHERE dossier_key=$1 AND table_name NOT IN ('dossier_user_access','edge_dossier__projet','dossier_group_override')",
        [key],
      )
    ).rows
      .filter((row) => !targets.has(row.source_key) && !linkedFile(row.source_key))
      .map((row) => row.source_key);
    report.push({
      sourceKey: key,
      dossierId: Number(dossier.targetId),
      outcomes,
      ...(attachments.unavailable.length > 0 || attachments.conflicts.length > 0
        ? {
            enrichment: {
              unavailableAttachments: attachments.unavailable,
              conflicts: attachments.conflicts,
            },
          }
        : {}),
      retainedRemovedRecords: stale,
      issues: sample.issues,
      ...(sample.locationCorrection ? { locationCorrection: sample.locationCorrection } : {}),
    });
  }
  return report;
}

async function writeRelatedRecords(client, sample, dossierId, targets) {
  const outcomes = [];
  const deleted = new Set();
  for (const record of sample.proposal.records ?? []) {
    const parent =
      record.table === "prescription"
        ? { decision_administrative: targets.get(record.parentSourceKey) }
        : { dossier: Number(dossierId) };
    const key = sample.identity.key;
    let result;
    // Deleting a decision deletes its prescriptions; none is recreated or added under it.
    if (record.table === "prescription" && deleted.has(record.parentSourceKey))
      result = deletedOutcome(record.sourceKey, record.table);
    else if (record.table === "evenement_phase_dossier")
      result = await writePhase(client, key, record, dossierId);
    else result = await writeRelatedRecord(client, key, record, parent);
    if (result.status === "deleted") deleted.add(record.sourceKey);
    targets.set(record.sourceKey, result.targetId);
    outcomes.push(result);
  }
  for (const creator of creatorRecords(sample)) {
    const result = await writeRecord(
      client,
      sample.identity.key,
      creator.sourceKey,
      creator.table,
      creator.values,
      { dossier: Number(dossierId) },
    );
    targets.set(creator.sourceKey, result.targetId);
    outcomes.push(result);
  }
  return outcomes;
}

const deletedOutcome = (sourceKey, table) => ({
  sourceKey,
  table,
  targetId: null,
  status: "deleted",
  preserved: [],
});

async function writeRelatedRecord(client, key, record, parent) {
  const moved = await moveImportedComment(client, key, record);
  if (moved === "deleted") return deletedOutcome(record.sourceKey, "commentaire");
  const target = relatedRecordTarget(record);
  const result = await writeRecord(
    client,
    key,
    record.sourceKey,
    target.table,
    target.values,
    parent,
  );
  return moved === "moved" && result.status === "unchanged"
    ? { ...result, status: "moved" }
    : result;
}

async function prepareDossier(client, sample, projectName) {
  const key = sample.identity.key,
    fields = {
      ...sample.proposal.dossier,
      name: onagreDemandeName(projectName, sample.proposal.dossier.onagre_demande_identifier),
      depot_date: derivedDepotDate(sample),
      onagre_projet_identifier: rawText(projetRow(sample).codeprojet),
      service_coordinateur_dau: serviceCoordinateurDau(sample),
    };
  if (!fields.onagre_projet_identifier) throw new Error(`Missing Onagre projet code: ${key}`);
  if (fields.main_activite != null) {
    const activities = (
      await client.query(
        `SELECT DISTINCT a.code, a.label FROM activite a
           JOIN activite_label canonical ON canonical.label=a.label
             AND canonical.activite_code=a.code AND NOT canonical.needs_review
           LEFT JOIN activite_label alias ON alias.activite_code=a.code AND NOT alias.needs_review
           WHERE a.code=$1 OR a.label=$1 OR alias.label=$1`,
        [fields.main_activite],
      )
    ).rows;
    if (activities.length !== 1)
      throw new Error(`Activity must resolve to one existing reviewed Pitchou activity: ${key}`);
    // Dossiers store labels; the referentiel resolves them back to activity codes.
    fields.main_activite = activities[0].label;
  }
  const owned = (
    await client.query(
      "SELECT target_id, last_fields FROM onagre_import.identity WHERE dossier_key=$1 AND source_key=$1",
      [key],
    )
  ).rows[0];
  // Source IDs identify demandes; Onagre display codes are not unique in the dump. An imported
  // demande keeps its dossier: a look-alike created since then is neither adopted nor blocking.
  const matches =
    !owned && fields.onagre_demande_identifier
      ? (
          await client.query(
            `SELECT d.id, EXISTS (
          SELECT 1 FROM onagre_import.identity i
          WHERE i.table_name='dossier' AND i.target_id=d.id::text
            AND i.source_key=i.dossier_key AND i.dossier_key LIKE 'onagre-national:demandes:%'
        ) AS imported_onagre FROM dossier d WHERE d.onagre_demande_identifier=$1`,
            [fields.onagre_demande_identifier],
          )
        ).rows
      : [];
  if (matches.some((row) => !row.imported_onagre))
    throw new Error(`Existing unowned dossier for ${key}; automatic adoption is disabled.`);
  // Earlier imports attached a generated species workbook. Keep managing the field, now null,
  // so replay detaches it; a pointer edited locally since raises a conflict to reconcile.
  if (owned && Object.hasOwn(owned.last_fields, "especes_impactees"))
    fields.especes_impactees = null;
  return fields;
}
