import { createHash } from "node:crypto";
import { reconciliationHash } from "../local-import/linked.mjs";

export const relationshipLabels = {
  demande_reference: "Même numéro de demande Onagre",
  project_reference: "Même numéro de projet Onagre",
  same_name_and_department: "Même nom, même département",
  similar_name_and_department: "Nom proche, même département",
};

/** Only conflicts without a shared demande reference go to the team review. */
export const needsTeamReview = (candidates) =>
  candidates.length > 0 &&
  candidates.every((candidate) => !candidate.reasons.includes("demande_reference"));

const date = (value) => (value ? String(value).slice(0, 10) : null);
const names = (communes) =>
  Array.isArray(communes)
    ? [...new Set(communes.map((commune) => commune?.name).filter(Boolean))]
    : [];
const list = (values) => (Array.isArray(values) ? values.filter(Boolean).map(String) : []);

function demandeFacts(demande) {
  const fields = demande.proposal.dossier;
  return {
    reference: fields.onagre_demande_identifier ?? "",
    deposit: date(fields.depot_date ?? fields.ddep_depot_date),
    signatures: demande.proposal.records
      .filter((record) => record.table === "decision_administrative")
      .map((record) => date(record.values.signature_date))
      .filter(Boolean),
    departments: list(fields.departments),
    communes: names(fields.communes),
  };
}

/** `target` carries the dossier columns plus the signature dates of its decisions. */
export function targetFacts(target) {
  return {
    reference: target.onagre_demande_identifier ?? "",
    deposit: date(target.depot_date ?? target.ddep_depot_date),
    signatures: list(target.signatures).map(date),
    departments: list(target.departments),
    communes: names(target.communes),
  };
}

export function reviewProject(project, candidates, targets) {
  const payload = {
    projectId: project.identity.sourceId,
    name: project.proposal.name,
    sourceHash: reconciliationHash(project),
    reason:
      "L’import a écarté ce projet : il ressemble à un dossier Pitchou existant, sans numéro de demande Onagre commun.",
    question: "Ce projet est-il déjà instruit dans un des dossiers Pitchou proposés ?",
    demandes: project.demandes.map((demande) => ({
      ...demandeFacts(demande),
      key: demande.identity.key,
      id: demande.identity.sourceId,
      linkedDossierId: null,
      linkReason: "",
      question: "Cette demande est-elle couverte par un des dossiers Pitchou proposés ?",
    })),
    candidates: candidates.map((candidate) => {
      const target = targets.get(candidate.dossierId);
      if (!target) throw new Error(`Missing candidate dossier ${candidate.dossierId}`);
      return {
        ...targetFacts(target),
        id: candidate.dossierId,
        name: target.name ?? "",
        relationship: candidate.reasons.map((reason) => relationshipLabels[reason]).join(" ; "),
      };
    }),
    omittedDemandeIds: (project.omittedDemandes ?? []).map((demande) => String(demande.id)),
  };
  return {
    project_id: payload.projectId,
    review_hash: createHash("sha256").update(JSON.stringify(payload)).digest("hex"),
    payload,
  };
}

/** Existing reviews are kept as they are; their decisions must not change meaning. */
export function withoutExistingReviews(rows, existing) {
  const projects = new Set(existing.map((row) => row.project_id));
  const demandes = new Set(existing.flatMap((row) => row.payload.demandes.map(({ key }) => key)));
  const kept = [],
    skipped = [];
  for (const row of rows)
    (projects.has(row.project_id) || row.payload.demandes.some(({ key }) => demandes.has(key))
      ? skipped
      : kept
    ).push(row);
  return { kept, skipped };
}
