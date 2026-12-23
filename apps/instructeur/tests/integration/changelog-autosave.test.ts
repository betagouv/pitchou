import { expect, test } from "vitest";
import { createSession, sessionReference } from "@pitchou/server/session.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { db } from "../setup/db.ts";
import { ADMIN_BASE_URL } from "../setup/integration-global.ts";

async function setup() {
  const [user] = await db("auth_user").insert({ email: "editor@pitchou.test" }).returning("*");
  await db("auth_permission").insert([
    { user_id: user.id, permission: "admin:access" },
    { user_id: user.id, permission: "admin:changelog:update" },
  ]);
  const login = () =>
    createSession({ userId: user.id, email: user.email, name: "Editor", idToken: null }, db);
  const token = await login();
  const [{ id }] = await db("changelog")
    .insert({ titre: "Initial", updated_by: user.email })
    .returning("id");
  const save = async (titre: string, order?: string, session = token) => {
    const headers = new Headers({ "content-type": "application/json" });
    if (order !== undefined) headers.set("X-Changelog-Autosave", order);
    const response = await fetchAuthenticated(session, `${ADMIN_BASE_URL}/api/changelog/${id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        titre,
        contenu: "",
        date: "2026-12-23",
        published: false,
        version_major: 1,
        version_minor: 0,
        version_patch: 0,
      }),
    });
    return response.status;
  };
  return { id, login, save };
}

test("autosaves are ordered independently per editor and session", async () => {
  const { id, login, save } = await setup();
  const editor = crypto.randomUUID();
  expect(await save("Récent", `${editor}:2`)).toBe(200);
  expect(await save("Ancien", `${editor}:1`)).toBe(409);
  expect(await save("Doublon", `${editor}:2`)).toBe(409);
  expect(await db("changelog").where({ id }).first("titre")).toEqual({ titre: "Récent" });
  expect(await save("Autre onglet", `${crypto.randomUUID()}:1`)).toBe(200);
  const otherSession = await login();
  expect(await save("Autre session", `${editor}:1`, otherSession)).toBe(200);
  expect(await db("changelog_autosave")).toHaveLength(3);
  await db("session")
    .where({ id: sessionReference(otherSession) })
    .delete();
  expect(await db("changelog_autosave")).toHaveLength(2);
  await db("changelog").where({ id }).delete();
  expect(await db("changelog_autosave")).toHaveLength(0);
  expect(await save("Supprimé", `${editor}:3`)).toBe(404);
});

test("a rejected version does not advance the save counter", async () => {
  const { save } = await setup();
  const order = `${crypto.randomUUID()}:1`;
  const [{ id }] = await db("changelog")
    .insert({
      titre: "Version existante",
      updated_by: "editor@pitchou.test",
      version_major: 1,
      version_minor: 0,
      version_patch: 0,
    })
    .returning("id");
  expect(await save("Conflit", order)).toBe(409);
  await db("changelog").where({ id }).delete();
  expect(await save("Nouvel essai", order)).toBe(200);
});

test("old clients can omit the header but invalid counters are rejected", async () => {
  const { save } = await setup();
  const editor = crypto.randomUUID();
  expect(await save("Ancien client")).toBe(200);
  for (const header of ["", "invalid:1", `${editor}:0`, `${editor}:2147483648`]) {
    expect(await save("Invalide", header)).toBe(400);
  }
  expect(await db("changelog").first("titre")).toEqual({ titre: "Ancien client" });
  expect(await db("changelog_autosave")).toHaveLength(0);
});
