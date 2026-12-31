import { expect, test, vi } from "vitest";
import {
  addEvenementForUser,
  deleteEvenementsByEmail,
} from "@pitchou/server/database/evenements_metriques.ts";
import { getRecentSearchesForUser } from "@pitchou/server/database/dossier_search.ts";
import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { expectDatabaseWaiter } from "../helpers/databaseLocks.ts";
import { db } from "../setup/db.ts";
import { INTEGRATION_BASE_URL } from "../setup/integration-global.ts";

vi.mock("@pitchou/server/database.ts", async () => ({
  directDatabaseConnection: (await import("../setup/db.ts")).db,
}));

function recordSearch(cap: string, text: string) {
  return fetchAuthenticated(cap, INTEGRATION_BASE_URL + "/api/metriques/evenements", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "rechercherDesDossiers",
      details: { filters: { text }, resultCount: 0 },
    }),
  });
}

test("account cleanup cannot split a search between analytics and recent suggestions", async () => {
  const { id, email, cap } = await createInstructeurWithCapToGroup(db);
  expect((await recordSearch(cap, "Prairie")).status).toBe(200);

  const blocker = await db.transaction();
  let response: Promise<Response> | undefined;
  let cleanup: Promise<number> | undefined;
  try {
    // Take the worker's snapshot while the suggestion insert is still pending.
    await blocker.raw("lock table dossier_search in share mode");
    const { rows } = await blocker.raw("select pg_backend_pid() as pid");
    response = recordSearch(cap, "Marais");
    await expectDatabaseWaiter(rows[0].pid, '%insert into "dossier_search"%');
    cleanup = db.transaction((trx) => deleteEvenementsByEmail(email, trx), {
      isolationLevel: "repeatable read",
    });
    await expectDatabaseWaiter(rows[0].pid, '%delete from "dossier_search"%');
    await blocker.commit();
    expect((await response).status).toBe(200);
    expect(await cleanup).toBe(1);
    expect(await getRecentSearchesForUser(id, db)).toEqual(["Marais"]);
    expect(await db("evenement_metrique").where({ personne: id }).pluck("details")).toEqual([
      { filters: { text: "Marais" }, resultCount: 0 },
    ]);
  } finally {
    if (!blocker.isCompleted()) await blocker.rollback();
    await Promise.allSettled([response, cleanup]);
  }
});

test("a rejected suggestion preserves analytics and keeps search terms out of logs", async () => {
  const { id } = await createInstructeurWithCapToGroup(db);
  const details = { filters: { text: "Prairie" }, resultCount: 0 };
  await db.raw(
    "ALTER TABLE dossier_search ADD CONSTRAINT reject_suggestion CHECK (false) NOT VALID",
  );
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await addEvenementForUser(id, { type: "rechercherDesDossiers", details });
    expect(log).toHaveBeenCalledExactlyOnceWith(
      "Échec de l’enregistrement de la suggestion de recherche.",
    );
  } finally {
    log.mockRestore();
    await db.raw("ALTER TABLE dossier_search DROP CONSTRAINT reject_suggestion");
  }
  expect(await getRecentSearchesForUser(id, db)).toEqual([]);
  expect(await db("evenement_metrique").where({ personne: id }).pluck("details")).toEqual([
    details,
  ]);
});
