const text = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);

function porteurName(porteur) {
  const values = porteur?.values ?? {};
  if (porteur?.type === "personne_physique")
    return text([values.first_names, values.last_name].filter(Boolean).join(" "));
  return text(values.legal_name ?? values.name);
}

/** What the page shows of a demande; contact details are left out. */
export function infosOnagre(proposal) {
  const dossier = proposal.dossier;
  return {
    porteur: porteurName(proposal.porteur),
    activite: text(dossier.main_activite),
    motifDerogation: text(dossier.motif_derogation),
    description: text(dossier.description),
    justification: text(dossier.no_other_satisfactory_solution_justification),
    communes: (dossier.communes ?? []).map((c) => (c.code ? `${c.name} (${c.code})` : c.name)),
    departements: dossier.departments ?? [],
    especes: [
      ...new Set((proposal.speciesImpacts ?? []).map((s) => s.values?.cd_ref).filter(Boolean)),
    ],
  };
}

/**
 * The reconciliation rows of one refused Onagre project. A demande whose reference is the one of a
 * single candidate dossier starts linked to it; the admin can undo the link.
 */
export function rapprochementRows(project, candidates) {
  const projetId = project.identity.sourceId;
  const own = project.demandes.filter((d) => d.identity.sourceTable === "demandes");
  const ownIds = new Set(own.map((d) => d.identity.sourceId));
  const candidats = candidates.flatMap((candidate) => {
    const demandeIds = candidate.demandeIds.filter((id) => ownIds.has(id));
    // A reference match found on another project's demande says nothing about this project.
    const raisons = candidate.reasons.filter(
      (reason) => reason !== "demande_reference" || demandeIds.length > 0,
    );
    if (raisons.length === 0) return [];
    return [
      {
        onagre_projet_id: projetId,
        dossier: candidate.dossierId,
        raisons,
        onagre_demande_ids: demandeIds,
      },
    ];
  });
  const demandes = own.map((d) => {
    const id = d.identity.sourceId;
    const sameReference = candidats.filter(
      (c) => c.raisons.includes("demande_reference") && c.onagre_demande_ids.includes(id),
    );
    const dossier = d.proposal.dossier;
    return {
      onagre_demande_id: id,
      onagre_projet_id: projetId,
      reference: dossier.onagre_demande_identifier || null,
      date_depot: dossier.ddep_depot_date ?? dossier.depot_date ?? null,
      statut: sameReference.length === 1 ? "liee" : "a_examiner",
      dossier_lie: sameReference.length === 1 ? sameReference[0].dossier : null,
      infos: infosOnagre(d.proposal),
    };
  });
  const original = own
    .flatMap((d) => d.source?.rows?.projet ?? [])
    .find((p) => p.projetid === projetId);
  return {
    projet: {
      onagre_projet_id: projetId,
      nom: project.proposal.name,
      code_projet: text(original?.codeprojet),
    },
    demandes,
    candidats,
  };
}
