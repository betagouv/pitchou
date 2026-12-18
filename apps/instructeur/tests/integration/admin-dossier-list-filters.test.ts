import { listDossiersForAdmin } from "@pitchou/server/database/dossier_admin_list.ts";
import type { ListAdminDossiersOptions } from "@pitchou/server/database/dossier_admin_list.ts";
import { expect, test } from "vitest";
import {
  attachDossierToGroupe,
  createDossier,
  createGroupeInstructeurs,
} from "../factories/index.ts";
import { admin } from "../helpers/administration.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { db } from "../setup/db.ts";
import { ADMIN_BASE_URL } from "../setup/integration-global.ts";

async function listedIds(filters: Partial<ListAdminDossiersOptions>): Promise<number[]> {
  const { dossiers, total } = await listDossiersForAdmin(
    { page: 1, pageSize: 200, ...filters },
    db,
  );
  expect(total).toBe(dossiers.length);
  return dossiers.map(({ id }) => id).toSorted((a, b) => a - b);
}

test("le filtre département principal retient un département ou les dossiers sans département", async () => {
  const herault = await createDossier(db, { primary_department: "34" });
  const gard = await createDossier(db, { primary_department: "30" });
  const withoutDepartment = await createDossier(db, { primary_department: null });

  expect(await listedIds({ primaryDepartment: "34" })).toEqual([herault.id]);
  expect(await listedIds({ primaryDepartment: null })).toEqual([withoutDepartment.id]);
  expect(await listedIds({})).toEqual([herault.id, gard.id, withoutDepartment.id]);

  const [summary] = (
    await listDossiersForAdmin({ page: 1, pageSize: 1, primaryDepartment: "30" }, db)
  ).dossiers;
  expect(summary.primary_department).toBe("30");
});

test("le filtre groupe instructeur retient les dossiers d'un groupe ou ceux sans groupe", async () => {
  const groupeA = await createGroupeInstructeurs(db, { name: "Groupe A" });
  const groupeB = await createGroupeInstructeurs(db, { name: "Groupe B" });
  // attachDossierToGroupe routes through groupe_departement: distinct fake codes keep each
  // routing rule from reaching the other dossiers.
  const inA = await createDossier(db, { primary_department: "filtre-a" });
  const inAAndB = await createDossier(db, { primary_department: "filtre-ab" });
  const inB = await createDossier(db, { primary_department: "filtre-b" });
  const withoutGroupe = await createDossier(db, { primary_department: "filtre-aucun" });
  await attachDossierToGroupe(db, inA.id, groupeA.id);
  await attachDossierToGroupe(db, inAAndB.id, groupeA.id);
  await attachDossierToGroupe(db, inAAndB.id, groupeB.id);
  await attachDossierToGroupe(db, inB.id, groupeB.id);

  expect(await listedIds({ groupe: groupeA.id })).toEqual([inA.id, inAAndB.id]);
  expect(await listedIds({ groupe: groupeB.id })).toEqual([inAAndB.id, inB.id]);
  expect(await listedIds({ groupe: null })).toEqual([withoutGroupe.id]);
});

test("les filtres département et groupe se combinent", async () => {
  const groupe = await createGroupeInstructeurs(db, { name: "Groupe combiné" });
  const target = await createDossier(db, { primary_department: "combine-1" });
  const otherDepartment = await createDossier(db, { primary_department: "combine-2" });
  await attachDossierToGroupe(db, target.id, groupe.id);
  await attachDossierToGroupe(db, otherDepartment.id, groupe.id);

  expect(await listedIds({ groupe: groupe.id, primaryDepartment: "combine-1" })).toEqual([
    target.id,
  ]);
});

test("l'API liste des dossiers accepte « none » et refuse les valeurs inconnues", async () => {
  const { token } = await admin();
  const withoutDepartment = await createDossier(db, { primary_department: null });
  await createDossier(db, { primary_department: "34" });
  const list = (query: string) =>
    fetchAuthenticated(token, `${ADMIN_BASE_URL}/api/dossiers?${query}`);

  const response = await list("primaryDepartment=none&groupe=none");
  expect(response.status).toBe(200);
  const { dossiers } = await response.json();
  expect(dossiers.map(({ id }: { id: number }) => id)).toEqual([withoutDepartment.id]);

  expect((await list("primaryDepartment=1000")).status).toBe(400);
  expect((await list("groupe=pas-un-uuid")).status).toBe(400);
});
