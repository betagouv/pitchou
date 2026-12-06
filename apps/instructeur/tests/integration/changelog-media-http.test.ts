import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { createSession } from "@pitchou/server/session.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { putPendingUpload } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";
import { ADMIN_BASE_URL, INTEGRATION_BASE_URL } from "../setup/integration-global.ts";

test("public media follows the saved entry while authenticated admin can preview uploads", async () => {
  const [user] = await db("auth_user").insert({ email: "changelog@pitchou.test" }).returning("*");
  await db("auth_permission").insert([
    { user_id: user.id, permission: "admin:access" },
    { user_id: user.id, permission: "admin:changelog:update" },
  ]);
  const token = await createSession(
    { userId: user.id, email: user.email, name: "Changelog", idToken: null },
    db,
  );
  const [entry] = await db("changelog")
    .insert({ titre: "Media", updated_by: user.email })
    .returning("id");
  const uploadUrl = `${ADMIN_BASE_URL}/api/changelog/${entry.id}/media`;
  const bytes = await readFile(
    new URL("../../../admin/static/favicon/apple-touch-icon.png", import.meta.url),
  );
  const register = async (content: Buffer) =>
    fetchAuthenticated(token, uploadUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file: await putPendingUpload(content, "sample.png", "image/png") }),
    });
  expect((await register(Buffer.from("Plain text"))).status).toBe(400);
  const uploaded = await register(bytes);
  expect(uploaded.status).toBe(201);
  const { url } = await uploaded.json();
  const publicUrl = INTEGRATION_BASE_URL + url;

  expect((await fetch(publicUrl)).status).toBe(404);
  expect((await fetch(ADMIN_BASE_URL + url, { redirect: "manual" })).status).toBe(302);
  const preview = await fetchAuthenticated(token, ADMIN_BASE_URL + url);
  expect(preview.status).toBe(200);
  expect(preview.headers.get("cache-control")).toBe("private, no-store");
  expect(preview.headers.get("content-type")).toBe("image/png");
  expect(preview.headers.get("x-content-type-options")).toBe("nosniff");
  expect(Buffer.from(await preview.arrayBuffer())).toEqual(bytes);

  await db("changelog")
    .where({ id: entry.id })
    .update({
      published: true,
      version_major: 1,
      version_minor: 0,
      version_patch: 0,
      contenu: `<p>src="${url}"</p>`,
    });
  expect((await fetch(publicUrl)).status).toBe(404);

  await db("changelog")
    .where({ id: entry.id })
    .update({ contenu: `<img src="${url}" />` });
  const published = await fetch(publicUrl);
  expect(published.status).toBe(200);
  expect(published.headers.get("cache-control")).toBe("public, no-cache");
  expect(published.headers.get("content-type")).toBe("image/png");
  expect(published.headers.get("x-content-type-options")).toBe("nosniff");
  expect(Buffer.from(await published.arrayBuffer())).toEqual(bytes);

  await db("changelog").where({ id: entry.id }).update({ published: false });
  expect((await fetch(publicUrl)).status).toBe(404);
  await db("changelog").where({ id: entry.id }).update({ published: true, contenu: "" });
  expect((await fetch(publicUrl)).status).toBe(404);
});
