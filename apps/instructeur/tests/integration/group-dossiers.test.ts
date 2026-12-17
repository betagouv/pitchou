import { listGroupDossiers } from "@pitchou/server/administration.ts";
import { changeAssignments } from "@pitchou/server/dossierRouting.ts";
import { expect, test } from "vitest";
import { createDossier, createGroupeInstructeurs } from "../factories/dossier.ts";
import { db } from "../setup/db.ts";

test("group dossiers paginate effective assignments, including manual read access", async () => {
  const group = await createGroupeInstructeurs(db);
  const other = await createGroupeInstructeurs(db, { name: "Autre groupe" });
  expect(await listGroupDossiers(group.id, 1, db)).toMatchObject({ total: 0, dossiers: [] });
  const manual = await createDossier(db, { primary_department: "75" });
  const automatic = [];
  for (let i = 0; i < 10; i++) {
    automatic.push(await createDossier(db, { primary_department: "69" }));
  }
  const excluded = await createDossier(db, { primary_department: "69" });
  await changeAssignments(db, async (trx) => {
    await trx("groupe_departement").insert([
      { groupe_instructeurs: group.id, department: "69" },
      { groupe_instructeurs: other.id, department: "69" },
    ]);
    await trx("dossier_group_override").insert([
      { groupe_instructeurs: group.id, dossier: manual.id, mode: "include", access_level: "read" },
      { groupe_instructeurs: group.id, dossier: excluded.id, mode: "exclude" },
    ]);
  });
  const first = await listGroupDossiers(group.id, 1, db);
  expect(first).toMatchObject({ total: 11, page: 1, pageCount: 2 });
  expect(first.dossiers).toEqual(
    automatic.reverse().map(({ id, name }) => ({ id, name, accessLevel: "instruct" })),
  );
  expect(await listGroupDossiers(group.id, 99, db)).toMatchObject({
    page: 2,
    dossiers: [{ id: manual.id, name: manual.name, accessLevel: "read" }],
  });
});
