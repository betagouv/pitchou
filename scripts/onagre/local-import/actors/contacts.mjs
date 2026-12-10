import { writeRecord } from "../writer.mjs";
import { identity, assertPrivatePerson } from "./identity.mjs";

/** Writes each person with its dossier involvement (`personne_contact` unless stated). */
export async function writeContacts(client, sample, dossierId, contacts) {
  const key = sample.identity.key,
    results = [];
  for (const contact of contacts) {
    const involvement = contact.involvement ?? "personne_contact";
    const personKey = `${contact.sourceKey}:person`,
      actorKey = `${contact.sourceKey}:contact`;
    const person = await identity(client, key, personKey),
      actor = await identity(client, key, actorKey);
    if (Boolean(person) !== Boolean(actor))
      throw new Error("Incomplete imported contact ownership");
    if (person) {
      const current = (
        await client.query("SELECT * FROM dossier_acteur WHERE id=$1 FOR UPDATE", [actor.target_id])
      ).rows[0];
      // A contact removed from the dossier in Pitchou stays removed, like a local edit.
      if (!current) {
        results.push(...removedContact(person, actor));
        continue;
      }
      if (
        String(current.personne_physique) !== person.target_id ||
        current.dossier !== dossierId ||
        current.involvement !== involvement
      )
        throw new Error("Imported contact was reassigned; reconcile before importing");
      await assertPrivatePerson(client, person.target_id, dossierId);
    }
    const saved = await writeRecord(
      client,
      key,
      personKey,
      "personne_physique",
      contact.values,
      {},
    );
    results.push(
      saved,
      await writeRecord(
        client,
        key,
        actorKey,
        "dossier_acteur",
        {},
        {
          dossier: dossierId,
          personne_physique: Number(saved.targetId),
          involvement,
        },
      ),
    );
  }
  return results;
}

/** The person and contact outcomes of an imported contact deleted in Pitchou. */
export function removedContact(person, actor) {
  return [person, actor].map((identity) => ({
    sourceKey: identity.source_key,
    table: identity.table_name,
    targetId: identity.target_id,
    status: "deleted",
    preserved: [],
  }));
}
