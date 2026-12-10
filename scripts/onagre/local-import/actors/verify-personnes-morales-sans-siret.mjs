import assert from "node:assert/strict";

function fixture(template) {
  const sample = structuredClone(template);
  sample.identity.sourceId += "2";
  sample.identity.key += "2";
  sample.proposal.dossier.onagre_demande_identifier += "2";
  sample.proposal.porteur = {
    // Prepared files still name this porteur type `organisation`.
    type: "organisation",
    values: {
      name: "Synthetic association",
      address: "Historical address",
      siren: null,
      verification_status: "source_declared",
      source: "onagre-national",
      source_reference: "projet:123:precisionpetitionnaire",
      verification_evidence: null,
    },
  };
  return sample;
}

export async function verifyPersonnesMoralesSansSiret(client, template, run) {
  const sample = fixture(template);
  const first = await run(sample);
  const sansSiret = first.outcomes.find((row) => row.table === "personne_morale_sans_siret");
  const person = first.outcomes.find((row) => row.table === "personne_physique");
  const link = async (dossierId) =>
    (
      await client.query(
        "SELECT p.* FROM dossier d JOIN porteur_de_projet p ON p.id=d.porteur_de_projet WHERE d.id=$1",
        [dossierId],
      )
    ).rows[0];
  const porteur = await link(first.dossierId);
  assert.equal(String(porteur.personne_morale_sans_siret), sansSiret.targetId);
  assert.equal(porteur.personne_morale, null);
  const replay = await run(sample);
  assert.deepEqual(
    first.outcomes.map((row) => row.targetId),
    replay.outcomes.map((row) => row.targetId),
  );
  assert(replay.outcomes.every((row) => row.status === "unchanged"));

  // Same source declaration in another demande creates an independent identity.
  const sibling = structuredClone(sample);
  sibling.identity.sourceId += "1";
  sibling.identity.key += "1";
  sibling.proposal.dossier.onagre_demande_identifier += "1";
  const other = await run(sibling);
  const otherSansSiret = other.outcomes.find((row) => row.table === "personne_morale_sans_siret");
  assert.notEqual(otherSansSiret.targetId, sansSiret.targetId);
  assert.notEqual((await link(other.dossierId)).id, porteur.id);
  assert.notEqual(
    other.outcomes.find((row) => row.table === "personne_physique").targetId,
    person.targetId,
  );

  sample.proposal.porteur.values.address = "Corrected historical address";
  assert.equal(
    (await run(sample)).outcomes.find((row) => row.table === "personne_morale_sans_siret").status,
    "updated",
  );
  assert.equal((await link(first.dossierId)).id, porteur.id);
  const context = {
    client,
    template,
    run,
    sample,
    sibling,
    first,
    other,
    sansSiret,
    otherSansSiret,
    person,
    porteur,
    link,
  };
  await verifyLocalChanges(context);
  await verifyUpgrade(context);
  console.log(
    "Passed PostgreSQL personne morale sans SIRET checks: independent declarations and SIRENs, provenance columns ignored, stable replay, corrections, local edits/conflicts, relationship and ownership protection, shared identity refusal, SIRET upgrade and unchanged contacts. Fixtures rolled back.",
  );
}

// A manually replaced porteur survives a change limited to ignored provenance.
async function verifyIgnoredProvenance(client, run, sample, first) {
  await client.query("SAVEPOINT manual_porteur");
  const [manualPerson] = (
    await client.query("INSERT INTO personne_physique (last_name) VALUES ('Manual') RETURNING id")
  ).rows;
  const [manualPorteur] = (
    await client.query(
      "INSERT INTO porteur_de_projet (personne_physique) VALUES ($1) RETURNING id",
      [manualPerson.id],
    )
  ).rows;
  await client.query("UPDATE dossier SET porteur_de_projet=$2 WHERE id=$1", [
    first.dossierId,
    manualPorteur.id,
  ]);
  const provenanceOnly = structuredClone(sample);
  provenanceOnly.proposal.porteur.values.verification_evidence = "Ignored provenance";
  assert(
    (await run(provenanceOnly)).outcomes
      .find((row) => row.table === "dossier_porteur")
      .preserved.includes("porteur_de_projet"),
  );
  await client.query("ROLLBACK TO SAVEPOINT manual_porteur");
}

async function verifyLocalChanges({
  client,
  run,
  sample,
  first,
  other,
  sansSiret,
  otherSansSiret,
  person,
  porteur,
}) {
  await client.query("UPDATE personne_morale_sans_siret SET name='Manual name' WHERE id=$1", [
    sansSiret.targetId,
  ]);
  assert(
    (await run(sample)).outcomes
      .find((row) => row.table === "personne_morale_sans_siret")
      .preserved.includes("name"),
  );
  async function rejected(value, pattern, mutate) {
    await client.query("SAVEPOINT sans_siret_check");
    try {
      if (mutate) await mutate();
      await assert.rejects(() => run(value), pattern);
    } finally {
      await client.query("ROLLBACK TO SAVEPOINT sans_siret_check");
    }
  }
  const conflict = structuredClone(sample);
  conflict.proposal.porteur.values.name = "Conflicting source name";
  conflict.proposal.contacts[0].values.phone = "Must roll back";
  await rejected(conflict, /Conflict/u);
  assert.notEqual(
    (await client.query("SELECT phone FROM personne_physique WHERE id=$1", [person.targetId]))
      .rows[0].phone,
    "Must roll back",
  );
  await rejected(sample, /relationship changed/u, () =>
    client.query("UPDATE porteur_de_projet SET personne_morale_sans_siret=$2 WHERE id=$1", [
      porteur.id,
      Number(otherSansSiret.targetId),
    ]),
  );
  await rejected(sample, /shared/u, () =>
    client.query("UPDATE dossier SET porteur_de_projet=$2 WHERE id=$1", [
      other.dossierId,
      porteur.id,
    ]),
  );
  await verifyIgnoredProvenance(client, run, sample, first);
  await rejected(sample, /ownership changed/u, () =>
    client.query(
      "DELETE FROM onagre_import.identity WHERE dossier_key=$1 AND table_name='personne_morale_sans_siret'",
      [sample.identity.key],
    ),
  );
}

async function verifyUpgrade({
  client,
  template,
  run,
  sample,
  sibling,
  first,
  other,
  sansSiret,
  person,
  porteur,
  link,
}) {
  // Identical SIRENs never merge two demandes' porteurs.
  Object.assign(sample.proposal.porteur.values, {
    verification_status: "verified",
    siren: "123456789",
    verification_evidence: "Synthetic official registry match",
  });
  await run(sample);
  Object.assign(sibling.proposal.porteur.values, { siren: "123456789" });
  await run(sibling);
  const stored = (
    await client.query("SELECT * FROM personne_morale_sans_siret WHERE id=$1", [sansSiret.targetId])
  ).rows[0];
  assert.deepEqual(Object.keys(stored).sort(), ["address", "id", "name", "siren"]);
  assert.equal(stored.siren, "123456789");
  assert.equal((await link(first.dossierId)).id, porteur.id);
  assert.notEqual(
    (await link(other.dossierId)).personne_morale_sans_siret,
    porteur.personne_morale_sans_siret,
  );
  const organisation = structuredClone(sample.proposal.porteur);
  sample.proposal.porteur = structuredClone(template.proposal.porteur);
  const upgraded = await run(sample);
  assert.equal((await link(first.dossierId)).personne_morale, template.proposal.porteur.siret);
  assert.equal((await link(first.dossierId)).personne_morale_sans_siret, null);
  assert.equal(
    upgraded.outcomes.find((row) => row.table === "personne_physique").targetId,
    person.targetId,
  );
  // No porteur uses the replaced personne morale any more: the database deletes it and the
  // importer forgets its identity.
  assert(!upgraded.retainedRemovedRecords.includes(sansSiret.sourceKey));
  assert.equal(
    (
      await client.query("SELECT 1 FROM personne_morale_sans_siret WHERE id=$1", [
        sansSiret.targetId,
      ])
    ).rowCount,
    0,
  );
  assert((await run(sample)).outcomes.every((row) => row.status === "unchanged"));

  // The source goes back to an organisation without SIRET: a new personne morale is created.
  sample.proposal.porteur = organisation;
  const reverted = await run(sample);
  const recreated = reverted.outcomes.find((row) => row.table === "personne_morale_sans_siret");
  assert.equal(recreated.status, "created");
  assert.notEqual(recreated.targetId, sansSiret.targetId);
  assert.equal(
    String((await link(first.dossierId)).personne_morale_sans_siret),
    recreated.targetId,
  );
}
