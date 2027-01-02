import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { listObjectMetadata, putObject } from "@pitchou/server/objectStorage.ts";
import { createSession } from "@pitchou/server/session.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { browserUploads } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";
import { ADMIN_BASE_URL, INTEGRATION_BASE_URL } from "../setup/integration-global.ts";

async function createEntry() {
  const [user] = await db("auth_user").insert({ email: "changelog@pitchou.test" }).returning("*");
  await db("auth_permission").insert([
    { user_id: user.id, permission: "admin:access" },
    { user_id: user.id, permission: "admin:changelog:update" },
    { user_id: user.id, permission: "admin:changelog:delete" },
  ]);
  const token = await createSession(
    { userId: user.id, email: user.email, name: "Changelog", idToken: null },
    db,
  );
  const [entry] = await db("changelog")
    .insert({ titre: "Media", updated_by: user.email })
    .returning("id");
  return { token, entry, userId: user.id };
}

test("a failed commit keeps the changelog entry and its media available", async () => {
  const { token, entry } = await createEntry();
  const file = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff.png";
  const mediaUrl = `/changelog-media/${entry.id}/${file}`;
  await db("changelog")
    .where({ id: entry.id })
    .update({ contenu: `<img src="${mediaUrl}" />` });
  await putObject(`changelog/${entry.id}/${file}`, Buffer.from("original"), "image/png");
  const url = `${ADMIN_BASE_URL}/api/changelog/${entry.id}`;
  // Let DELETE succeed, then make PostgreSQL reject COMMIT in the Admin server.
  await db.raw(`CREATE TABLE test_changelog_reference (
    entry_id integer REFERENCES changelog(id) DEFERRABLE INITIALLY DEFERRED
  )`);
  try {
    await db("test_changelog_reference").insert({ entry_id: entry.id });
    const response = await fetchAuthenticated(token, url, { method: "DELETE" });
    expect(response.status).toBe(500);
    expect(await db("changelog").where({ id: entry.id })).toHaveLength(1);
    const preview = await fetchAuthenticated(token, ADMIN_BASE_URL + mediaUrl);
    expect(preview.status).toBe(200);
    expect(await preview.text()).toBe("original");
  } finally {
    await db.schema.dropTable("test_changelog_reference");
  }
});

test("public media follows the saved entry while authenticated admin can preview uploads", async () => {
  const { token, entry, userId } = await createEntry();
  const uploadUrl = `${ADMIN_BASE_URL}/api/changelog/${entry.id}/media`;
  const bytes = await readFile(
    new URL("../../../admin/static/favicon/apple-touch-icon.png", import.meta.url),
  );
  const register = async (content: Buffer) =>
    fetchAuthenticated(token, uploadUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        file: await browserUploads(userId).put(content, "sample.png", "image/png"),
      }),
    });
  expect((await register(Buffer.from("Plain text"))).status).toBe(400);
  const uploaded = await register(bytes);
  expect(uploaded.status).toBe(201);
  const { url } = await uploaded.json();
  const publicUrl = INTEGRATION_BASE_URL + url;
  const [stored] = await listObjectMetadata(`changelog/${entry.id}/`);
  expect(stored.lastModified).toBeInstanceOf(Date);

  expect((await fetch(publicUrl)).status).toBe(404);
  expect((await fetch(ADMIN_BASE_URL + url, { redirect: "manual" })).status).toBe(302);
  const preview = await fetchAuthenticated(token, ADMIN_BASE_URL + url);
  expect(preview.status).toBe(200);
  expect(preview.headers.get("cache-control")).toBe("private, no-store");
  expect(preview.headers.get("content-type")).toBe("image/png");
  expect(preview.headers.get("x-content-type-options")).toBe("nosniff");
  expect(Buffer.from(await preview.arrayBuffer())).toEqual(bytes);

  const save = (contenu: string, published = true) =>
    fetchAuthenticated(token, `${ADMIN_BASE_URL}/api/changelog/${entry.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        titre: "Media",
        date: "2026-12-23",
        published,
        version_major: 1,
        version_minor: 0,
        version_patch: 0,
        contenu,
      }),
    });
  const cleanup = () => fetchAuthenticated(token, uploadUrl, { method: "DELETE" });
  const embedded = `<p>src="</p><img src="${url}" />`;
  expect((await save(embedded)).status).toBe(200);
  expect((await fetch(publicUrl)).status).toBe(200);
  expect((await cleanup()).status).toBe(204);
  const published = await fetch(publicUrl);
  expect(published.status).toBe(200);
  expect(published.headers.get("cache-control")).toBe("public, no-cache");
  expect(published.headers.get("content-type")).toBe("image/png");
  expect(published.headers.get("x-content-type-options")).toBe("nosniff");
  expect(Buffer.from(await published.arrayBuffer())).toEqual(bytes);

  expect((await save(embedded, false)).status).toBe(200);
  expect((await fetch(publicUrl)).status).toBe(404);
  expect((await save("")).status).toBe(200);
  expect((await fetch(publicUrl)).status).toBe(404);

  expect((await save(`<p>src="${url}"</p>`)).status).toBe(200);
  expect((await fetch(publicUrl)).status).toBe(404);
  expect((await fetchAuthenticated(token, ADMIN_BASE_URL + url)).status).toBe(200);
  expect((await cleanup()).status).toBe(204);
  expect((await fetchAuthenticated(token, ADMIN_BASE_URL + url)).status).toBe(200);
  expect((await fetch(publicUrl)).status).toBe(404);

  const deleted = await fetchAuthenticated(token, `${ADMIN_BASE_URL}/api/changelog/${entry.id}`, {
    method: "DELETE",
  });
  expect(deleted.status).toBe(204);
  expect(await listObjectMetadata(`changelog/${entry.id}/`)).toEqual([]);
  // Simulate an object left behind by a storage timeout after the database commit.
  await putObject(stored.key, bytes, "image/png");
  expect((await fetchAuthenticated(token, ADMIN_BASE_URL + url)).status).toBe(404);
  expect((await fetch(publicUrl)).status).toBe(404);
});
