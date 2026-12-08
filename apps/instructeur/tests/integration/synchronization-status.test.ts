import { expect, test } from "vitest";
import { db } from "../setup/db.ts";
import { INTEGRATION_BASE_URL } from "../setup/integration-global.ts";

test("the public synchronization status returns only the latest successful date", async () => {
  const results = () => db("demarche_numerique_88444_synchronization_result");
  await results().insert({
    timestamp: "2026-11-25T10:00:00.000Z",
    success: false,
    error: "Synthetic internal synchronization error",
  });
  const url = `${INTEGRATION_BASE_URL}/resultats-synchronisation`;
  const noSuccess = await fetch(url);
  expect(noSuccess.status).toBe(200);
  expect(await noSuccess.json()).toEqual([]);

  const timestamp = "2026-11-25T09:00:00.000Z";
  await results().insert({ success: true, timestamp });
  const withSuccess = await fetch(url);
  expect(withSuccess.status).toBe(200);
  expect(await withSuccess.json()).toEqual([{ success: true, timestamp }]);
});
