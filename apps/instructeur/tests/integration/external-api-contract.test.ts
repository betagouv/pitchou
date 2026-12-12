import { expect, test } from "vitest";
import { createApiKey } from "@pitchou/server/database/externalApi/keys.ts";
import { savePorteursDeProjet } from "@pitchou/server/database/porteur_de_projet.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import { dossierReadScope } from "@pitchou/types/externalApi.ts";
import type { PorteurDeProjetInitializer } from "@pitchou/types/porteurDeProjet.ts";
import { createDossier } from "../factories/dossier.ts";
import { readExternalApiJson as readJson } from "../helpers/externalApi.ts";
import { responseSchema, schemaErrors } from "../helpers/openApi.ts";
import { db } from "../setup/db.ts";

test("responses for an Onagre-shaped dossier match the published OpenAPI contract", async () => {
  const [user] = await db("auth_user").insert({ email: "contract@example.test" }).returning("id");
  await db("auth_permission").insert({ user_id: user.id, permission: "dossier:read" });
  const dossier = await createDossier(db, { name: "Mare forestière" });
  await db("dossier_user_access").insert({
    dossier: dossier.id,
    user_id: user.id,
    access_level: "read",
  });
  await savePorteursDeProjet(
    new Map<DossierId, PorteurDeProjetInitializer>([
      [
        dossier.id as DossierId,
        { type: "personne_morale_sans_siret", name: "Association", address: null, siren: null },
      ],
    ]),
    db,
  );
  // Onagre phases may have no known date.
  await db("evenement_phase_dossier").insert([
    { dossier: dossier.id, phase: "Instruction", timestamp: new Date("2025-01-01") },
    { dossier: dossier.id, phase: "Contrôle", timestamp: null },
  ]);
  const { secret } = await createApiKey(
    { user_id: user.id },
    { label: "Contrat", scopes: [dossierReadScope], days: 30 },
    db,
  );

  const read = await readJson(secret, `/dossiers/${dossier.id}`);
  expect(read.porteur_de_projet).toMatchObject({ type: "personne_morale_sans_siret" });
  expect(schemaErrors(read, responseSchema("/dossiers/{id}"))).toEqual([]);
  // The validator does reject a porteur outside the documented variants.
  const unknownPorteur = { ...read, porteur_de_projet: { type: "personne_morale" } };
  expect(schemaErrors(unknownPorteur, responseSchema("/dossiers/{id}"))).not.toEqual([]);

  const events = await readJson(secret, `/dossiers/${dossier.id}/phase-events`);
  expect(events).toContainEqual(expect.objectContaining({ status_changed_at: null }));
  expect(schemaErrors(events, responseSchema("/dossiers/{id}/phase-events"))).toEqual([]);

  const list = await readJson(secret, "/dossiers");
  expect(list.dossiers).toEqual([expect.objectContaining({ id: dossier.id })]);
  expect(schemaErrors(list, responseSchema("/dossiers"))).toEqual([]);
});
