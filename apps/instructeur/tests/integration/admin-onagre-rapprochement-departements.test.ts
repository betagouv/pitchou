import { listRapprochementProjets } from "@pitchou/server/onagre/rapprochement.ts";
import { expect, test } from "vitest";
import { db } from "../setup/db.ts";

const projet = async (id: string, demandes: Record<string, unknown>[]) => {
  await db("onagre_rapprochement_projet").insert({ onagre_projet_id: id, nom: `Projet ${id}` });
  await db("onagre_rapprochement_demande").insert(
    demandes.map((infos, index) => ({
      onagre_demande_id: `${id}-${index}`,
      onagre_projet_id: id,
      infos: JSON.stringify(infos),
    })),
  );
};

test("a project lists the distinct departements of its demandes", async () => {
  await projet("200", [{ departements: ["83", "13"] }, { departements: ["13"] }]);
  await projet("201", [{ departements: [] }, {}]);

  const departements = Object.fromEntries(
    (await listRapprochementProjets(db)).map((p) => [p.onagreProjetId, p.departements]),
  );
  expect(departements).toEqual({ "200": ["13", "83"], "201": [] });
});
