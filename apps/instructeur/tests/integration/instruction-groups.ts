import { expect } from "vitest";
import type { DossierAssignment } from "@pitchou/types/capabilities.ts";
import { db } from "../setup/db.ts";
import { INTEGRATION_BASE_URL } from "../setup/integration-global.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import {
  createInstructeurWithCapToGroup,
  createInstructeurWithDossier,
} from "../factories/index.ts";

export async function setup() {
  const actor = await createInstructeurWithDossier(db, { nomGroupe: "Bretagne" });
  const receiver = await createInstructeurWithCapToGroup(db, { nomGroupe: "Pays de la Loire" });
  const dossier = actor.dossier.id;
  const url = `${INTEGRATION_BASE_URL}/dossier/${dossier}/followers`;
  const load = (cap = actor.cap) => fetchAuthenticated(cap, url + "?includeGroups=true");
  const read = async (): Promise<DossierAssignment> => {
    const response = await load();
    expect(response.status).toBe(200);
    return response.json();
  };
  const save = (
    version: string,
    groups: string[] | undefined,
    personneEmails?: string[],
    cap = actor.cap,
  ) =>
    fetchAuthenticated(cap, url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version, groups, personneEmails }),
    });
  return { actor, receiver, dossier, read, save, load };
}
