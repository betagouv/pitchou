import { deleteExternalApiRequestsByUserEmail } from "@pitchou/server/database/externalApi/requests.ts";
import { expect, test } from "vitest";
import { db } from "../setup/db.ts";

test("email-based cleanup deletes only the personal account's API request history", async () => {
  const email = "owner@example.test";
  const [owner, other] = await db("auth_user")
    .insert([{ email }, { email: "other@example.test" }])
    .returning("id");
  const rows = [
    { user_id: owner.id, query: { q: "Personal search" } },
    { user_id: other.id, query: { q: email } },
    { client_id: "service", query: { q: email } },
    {},
  ];
  await db("external_api_request").insert(
    rows.map((row) => ({
      request_id: db.raw("gen_random_uuid()"),
      requested_at: db.fn.now(),
      method: "GET",
      status: 200,
      duration_ms: 10,
      ...row,
    })),
  );

  expect(await deleteExternalApiRequestsByUserEmail(email, db)).toBe(1);
  expect(await db("external_api_request").select("user_id", "client_id")).toEqual(
    expect.arrayContaining([
      { user_id: other.id, client_id: null },
      { user_id: null, client_id: "service" },
      { user_id: null, client_id: null },
    ]),
  );
  expect(await db("external_api_request")).toHaveLength(3);
});
