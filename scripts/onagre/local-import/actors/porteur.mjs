import { isDeepStrictEqual } from "node:util";
import { writeRecord } from "../writer.mjs";
import {
  identity,
  assertPrivatePerson,
  assertPrivatePersonneMoraleSansSiret,
  assertPorteurRelationship,
} from "./identity.mjs";
import { writeCompany } from "./company.mjs";

async function resolvePorteur(client, proposal, previous, key, sourceKey, dossierId) {
  const results = [];
  let porteurId = null,
    personId = null,
    personneMoraleSansSiretId = null,
    siret = null;
  if (proposal?.type === "personne_morale") {
    results.push(await writeCompany(client, proposal));
    siret = proposal.siret;
    let link = (
      await client.query(
        "SELECT id FROM porteur_de_projet WHERE personne_morale=$1 ORDER BY id LIMIT 1",
        [siret],
      )
    ).rows[0];
    if (!link)
      link = (
        await client.query(
          "INSERT INTO porteur_de_projet (personne_morale) VALUES ($1) RETURNING id",
          [siret],
        )
      ).rows[0];
    porteurId = link.id;
  } else if (proposal?.type === "personne_physique") {
    const personKey = `${sourceKey}:person`;
    const person = await identity(client, key, personKey);
    if (person) await assertPrivatePerson(client, person.target_id, dossierId);
    const saved = await writeRecord(
      client,
      key,
      personKey,
      "personne_physique",
      proposal.values,
      {},
    );
    results.push(saved);
    personId = Number(saved.targetId);
    if (previous?.personId === personId) porteurId = previous.porteurId;
    else
      porteurId = (
        await client.query(
          "INSERT INTO porteur_de_projet (personne_physique) VALUES ($1) RETURNING id",
          [personId],
        )
      ).rows[0].id;
  } else if (proposal?.type === "organisation") {
    const personneMoraleSansSiretKey = `${sourceKey}:personne_morale_sans_siret`;
    const owned = await identity(client, key, personneMoraleSansSiretKey);
    if (owned) await assertPrivatePersonneMoraleSansSiret(client, owned.target_id, dossierId);
    const { name, address, siren } = proposal.values;
    const saved = await writeRecord(
      client,
      key,
      personneMoraleSansSiretKey,
      "personne_morale_sans_siret",
      { name, address, siren },
      {},
    );
    results.push(saved);
    personneMoraleSansSiretId = Number(saved.targetId);
    if (previous?.personneMoraleSansSiretId === personneMoraleSansSiretId)
      porteurId = previous.porteurId;
    else
      porteurId = (
        await client.query(
          "INSERT INTO porteur_de_projet (personne_morale_sans_siret) VALUES ($1) RETURNING id",
          [personneMoraleSansSiretId],
        )
      ).rows[0].id;
  }
  return { results, porteurId, personId, personneMoraleSansSiretId, siret };
}

// Verification metadata and prepared provenance neither change the business identity nor cause
// a conflict, and are not stored.
export function businessPorteur(proposal) {
  if (proposal?.type === "organisation") {
    const { name, address, siren } = proposal.values;
    return { type: proposal.type, values: { name, address, siren } };
  }
  return (
    proposal &&
    Object.fromEntries(Object.entries(proposal).filter(([field]) => field !== "verification"))
  );
}

export async function writePorteur(client, sample, dossierId, proposal = sample.proposal.porteur) {
  if (proposal === undefined) return [];
  const key = sample.identity.key,
    sourceKey = `${key}:porteur`;
  const owned = await identity(client, key, sourceKey);
  const current = (
    await client.query("SELECT porteur_de_projet FROM dossier WHERE id=$1 FOR UPDATE", [dossierId])
  ).rows[0];
  if (owned && (owned.table_name !== "dossier_porteur" || owned.target_id !== String(dossierId)))
    throw new Error("Porteur ownership changed");
  const previous = owned?.last_fields;
  const business = businessPorteur(proposal);
  const result = {
    sourceKey,
    table: "dossier_porteur",
    targetId: String(dossierId),
    status: "unchanged",
    preserved: [],
  };
  if (current.porteur_de_projet !== (previous?.porteurId ?? null)) {
    if (previous && isDeepStrictEqual(previous.proposal, business)) {
      result.preserved.push("porteur_de_projet");
      return [result];
    }
    throw new Error("Porteur edited locally; reconcile before importing");
  }
  await assertPorteurRelationship(client, previous, key, sourceKey, dossierId);
  const { results, porteurId, personId, personneMoraleSansSiretId, siret } = await resolvePorteur(
    client,
    proposal,
    previous,
    key,
    sourceKey,
    dossierId,
  );
  if (porteurId !== current.porteur_de_projet) {
    await client.query("UPDATE dossier SET porteur_de_projet=$2 WHERE id=$1", [
      dossierId,
      porteurId,
    ]);
    result.status = owned ? "updated" : "created";
    if (owned) result.updated = ["porteur_de_projet"];
  }
  await forgetDeletedPersonneMoraleSansSiret(
    client,
    key,
    sourceKey,
    previous,
    personneMoraleSansSiretId,
  );
  await client.query(
    `INSERT INTO onagre_import.identity (dossier_key,source_key,table_name,target_id,last_fields)
    VALUES ($1,$2,'dossier_porteur',$3,$4) ON CONFLICT (dossier_key,source_key) DO UPDATE SET last_fields=EXCLUDED.last_fields`,
    [
      key,
      sourceKey,
      String(dossierId),
      JSON.stringify({ proposal: business, porteurId, personId, personneMoraleSansSiretId, siret }),
    ],
  );
  return [...results, result];
}

// The database deletes a personne morale sans SIRET once no porteur uses it. Forget its identity, so
// a later return of the source to an organisation creates a new one instead of failing.
async function forgetDeletedPersonneMoraleSansSiret(client, key, sourceKey, previous, currentId) {
  const formerId = previous?.personneMoraleSansSiretId;
  if (!formerId || formerId === currentId) return;
  const { rowCount } = await client.query("SELECT 1 FROM personne_morale_sans_siret WHERE id=$1", [
    formerId,
  ]);
  if (rowCount === 0)
    await client.query(
      "DELETE FROM onagre_import.identity WHERE dossier_key=$1 AND source_key=$2",
      [key, `${sourceKey}:personne_morale_sans_siret`],
    );
}
