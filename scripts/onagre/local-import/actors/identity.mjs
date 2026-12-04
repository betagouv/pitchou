export async function identity(client, key, sourceKey) {
  return (
    await client.query(
      "SELECT * FROM onagre_local_import.identity WHERE dossier_key=$1 AND source_key=$2 FOR UPDATE",
      [key, sourceKey],
    )
  ).rows[0];
}
export async function assertPrivatePerson(client, personId, dossierId) {
  const other = await client.query(
    `SELECT 1 FROM dossier_acteur WHERE personne_physique=$1 AND dossier<>$2
    UNION ALL SELECT 1 FROM porteur_de_projet p JOIN dossier d ON d.porteur_de_projet=p.id
    WHERE p.personne_physique=$1 AND d.id<>$2`,
    [personId, dossierId],
  );
  if (other.rows.length > 0)
    throw new Error(
      "Imported person is now shared with another demande; reconcile before importing",
    );
}

export async function assertPrivatePersonneMoraleSansSiret(
  client,
  personneMoraleSansSiretId,
  dossierId,
) {
  const other = await client.query(
    `SELECT 1 FROM porteur_de_projet p JOIN dossier d ON d.porteur_de_projet=p.id
    WHERE p.personne_morale_sans_siret=$1 AND d.id<>$2`,
    [personneMoraleSansSiretId, dossierId],
  );
  if (other.rows.length > 0)
    throw new Error(
      "Imported personne morale sans SIRET is now shared with another demande; reconcile before importing",
    );
}

export async function assertPorteurRelationship(client, previous, key, sourceKey, dossierId) {
  if (!previous?.porteurId) return;
  const link = (
    await client.query("SELECT * FROM porteur_de_projet WHERE id=$1 FOR UPDATE", [
      previous.porteurId,
    ])
  ).rows[0];
  if (
    !link ||
    link.personne_morale !== previous.siret ||
    link.personne_physique !== previous.personId ||
    link.personne_morale_sans_siret !== (previous.personneMoraleSansSiretId ?? null)
  )
    throw new Error("Imported porteur relationship changed");
  if (previous.personneMoraleSansSiretId) {
    const owned = await identity(client, key, `${sourceKey}:personne_morale_sans_siret`);
    if (
      owned?.table_name !== "personne_morale_sans_siret" ||
      owned.target_id !== String(previous.personneMoraleSansSiretId)
    )
      throw new Error(
        "Imported personne morale sans SIRET ownership changed; reconcile before importing",
      );
    await assertPrivatePersonneMoraleSansSiret(
      client,
      previous.personneMoraleSansSiretId,
      dossierId,
    );
  }
}
