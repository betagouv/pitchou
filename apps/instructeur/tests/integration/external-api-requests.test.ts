import { createApiKey } from "@pitchou/server/database/externalApi/keys.ts";
import { deleteExternalApiRequestsBeforeDate } from "@pitchou/server/database/externalApi/requests.ts";
import {
  accountReadScope,
  dossierReadScope,
  referenceReadScope,
} from "@pitchou/types/externalApi.ts";
import { expect, test } from "vitest";
import { createDossier } from "../factories/dossier.ts";
import { db } from "../setup/db.ts";
import { INTEGRATION_BASE_URL } from "../setup/integration-global.ts";

function request(path: string, method: string, credential?: string) {
  const headers = new Headers();
  if (credential) headers.set("Authorization", `Bearer ${credential}`);
  if (method === "PUT") headers.set("Content-Type", "application/json");
  return fetch(`${INTEGRATION_BASE_URL}/api/v1${path}`, {
    method,
    headers,
  });
}

async function expectRequest(response: Response, status: number, fields: object) {
  expect(response.status).toBe(status);
  expect(response.headers.has("X-Request-Id")).toBe(false);
  const requestId = response.headers.get("X-Pitchou-Request-Id");
  expect(requestId).toMatch(/^[\da-f-]{36}$/u);
  const record = await db("external_api_request").where({ request_id: requestId }).first();
  expect(record).toMatchObject({ ...fields, status, requested_at: expect.any(Date) });
  expect(record.duration_ms).toBeGreaterThanOrEqual(0);
  return record;
}

test("records API endpoints with their methods, targets and authenticated callers", async () => {
  const [user] = await db("auth_user").insert({ email: "tester@example.test" }).returning("id");
  const personal = await createApiKey(
    { user_id: user.id },
    { label: "Personal", scopes: [accountReadScope], days: 7 },
    db,
  );
  const clientId = "test-service";
  await db("external_api_client").insert({ client_id: clientId, enabled: true });
  const service = await createApiKey(
    { client_id: clientId },
    { label: "Service", scopes: [dossierReadScope, referenceReadScope], days: 7 },
    db,
  );
  const dossier = await createDossier(db);
  await db("external_api_dossier_grant").insert({
    client_id: clientId,
    dossier: dossier.id,
    scope: dossierReadScope,
  });

  const own = await request("/account/api-keys", "GET", personal.secret);
  await expectRequest(own, 200, {
    endpoint: "/api/v1/account/api-keys",
    method: "GET",
    user_id: user.id,
    key_id: personal.key.id,
    client_id: null,
  });
  const report = await request(`/dossiers/${dossier.id}/phase-events`, "HEAD", service.secret);
  expect(await report.text()).toBe("");
  await expectRequest(report, 200, {
    endpoint: "/api/v1/dossiers/[id]/phase-events",
    method: "HEAD",
    dossier_id: dossier.id,
    key_id: service.key.id,
    client_id: clientId,
    user_id: null,
  });
  const denied = await request("/references/stats", "GET", personal.secret);
  await expectRequest(denied, 403, {
    endpoint: "/api/v1/references/stats",
    key_id: personal.key.id,
  });
  expect(await db("external_api_request")).toHaveLength(3);
});

test("records the validated dossier list query for personal and service keys", async () => {
  const [user] = await db("auth_user").insert({ email: "tester@example.test" }).returning("id");
  const personal = await createApiKey(
    { user_id: user.id },
    { label: "Personal", scopes: [dossierReadScope], days: 7 },
    db,
  );
  const clientId = "test-service";
  await db("external_api_client").insert({ client_id: clientId, enabled: true });
  const service = await createApiKey(
    { client_id: clientId },
    { label: "Service", scopes: [dossierReadScope], days: 7 },
    db,
  );
  const q = "Projet Martin à Toulouse";
  const filters = `after=12&limit=5&status=instruction&department=31&q=${encodeURIComponent(` ${q} `)}`;
  const query = { after: 12, limit: 5, status: "instruction", department: "31", q };
  await expectRequest(await request(`/dossiers?${filters}`, "GET", service.secret), 200, {
    query,
    client_id: clientId,
  });
  await expectRequest(
    await request(`/dossiers?${filters}&followed=false`, "GET", personal.secret),
    200,
    { query: { ...query, followed: false }, user_id: user.id },
  );
  const unfiltered = await expectRequest(
    await request("/dossiers", "GET", service.secret),
    200,
    {},
  );
  expect(unfiltered.query).toEqual({});

  await expectRequest(await request(`/dossiers?${filters}`, "GET"), 401, { query: null });
  for (const invalid of ["q=search&unknown=private", "q=search%00", "q=search&followed=true"]) {
    await expectRequest(await request(`/dossiers?${invalid}`, "GET", service.secret), 400, {
      query: null,
    });
  }
});

test("purges API requests before the retention cutoff", async () => {
  const cutoff = new Date("2026-01-01T00:00:00Z");
  const older = new Date(cutoff.getTime() - 1);
  const recent = new Date(cutoff.getTime() + 1);
  await db("external_api_request").insert(
    [older, cutoff, recent].map((requested_at) => ({
      request_id: db.raw("gen_random_uuid()"),
      requested_at,
      method: "GET",
      status: 200,
      duration_ms: 10,
      query: { q: "Projet Martin" },
    })),
  );
  expect(await deleteExternalApiRequestsBeforeDate(cutoff, db)).toBe(1);
  expect(await db("external_api_request").orderBy("requested_at").pluck("requested_at")).toEqual([
    cutoff,
    recent,
  ]);
});

test("records rejected requests and public docs without retaining untrusted inputs", async () => {
  const [user] = await db("auth_user").insert({ email: "tester@example.test" }).returning("id");
  const { key, secret } = await createApiKey(
    { user_id: user.id },
    { label: "Personal", scopes: [accountReadScope], days: 7 },
    db,
  );

  const invalid = await request("/references/private-path?q=private-query", "GET", "private-token");
  const anon = { key_id: null, user_id: null, client_id: null };
  const invalidRecord = await expectRequest(invalid, 401, {
    endpoint: "/api/v1/references/[resource]",
    ...anon,
  });
  expect(JSON.stringify(invalidRecord)).not.toContain("private-");
  await expectRequest(await request("/unknown/foo/bar", "GET", secret), 404, {
    endpoint: null,
    key_id: key.id,
  });
  const encoded = await fetch(`${INTEGRATION_BASE_URL}/%61pi/v1/unknown/foo/bar`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  await expectRequest(encoded, 404, { endpoint: null, key_id: key.id });
  await expectRequest(await request("/account", "PUT", secret), 405, {
    endpoint: "/api/v1/account",
    method: "PUT",
    key_id: key.id,
  });

  await db("external_api_key")
    .where({ id: key.id })
    .update({ rate_window_start: db.raw("statement_timestamp() + interval '1 minute'") });
  await expectRequest(await request("/account", "GET", secret), 429, { key_id: key.id });
  await db("external_api_key").where({ id: key.id }).update({ revoked_at: db.fn.now() });
  await expectRequest(await request("/account", "GET", secret), 401, { key_id: key.id });
  await expectRequest(await request("/docs", "GET"), 200, { endpoint: "/api/v1/docs", ...anon });
  await expectRequest(await request("/openapi.json", "GET"), 200, {
    endpoint: "/api/v1/openapi.json",
    ...anon,
  });
  expect(await db("external_api_request")).toHaveLength(8);
});
