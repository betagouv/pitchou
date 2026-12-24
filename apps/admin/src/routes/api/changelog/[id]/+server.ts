import { withAdminWriteAccess } from "#lib/server/writeAccess.ts";
import { error, json, text } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { deleteAllChangelogMedia } from "@pitchou/server/changelogMedia.ts";
import {
  deleteChangelogEntry,
  isValidIdParam,
  updateChangelogEntry,
  validateChangelogPayload,
} from "@pitchou/server/database/changelog.ts";

const AUTOSAVE_HEADER = /^([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}):([1-9]\d{0,9})$/iu;

export const PUT: RequestHandler = async ({ request, params, locals }) => {
  const { id } = params;
  if (!id || !isValidIdParam(id)) {
    error(400, "Paramètre 'id' invalide");
  }

  const validation = validateChangelogPayload(await request.json());
  if (!validation.ok) {
    error(400, validation.message);
  }

  // Editors opened before deployment still send saves without a sequence.
  const header = request.headers.get("X-Changelog-Autosave");
  const match = header?.match(AUTOSAVE_HEADER);
  const sequence = Number(match?.[2]);
  if (header !== null && (!match || sequence > 2_147_483_647)) {
    error(400, "Séquence d’enregistrement invalide.");
  }

  // `updated_by` is always the logged-in admin email, never trusted from the client.
  try {
    const result = await withAdminWriteAccess(locals, "admin:changelog:update", (trx, actor) =>
      updateChangelogEntry(
        Number(id),
        { ...validation.value, updated_by: actor.email },
        trx,
        match ? { editorId: match[1], sequence, sessionId: locals.sessionReference! } : undefined,
      ),
    );
    if (result === "missing") error(404, "Cette entrée n’existe plus.");
    if (result === "superseded") {
      return text("Un enregistrement plus récent a déjà été effectué.", { status: 409 });
    }
  } catch (err) {
    const code = (err as { code?: unknown }).code;
    // Admin can start before Instructeur applies the shared database migration.
    if (match && code === "42P01") {
      return text("Réessayez après la mise à jour de Pitchou.", { status: 503 });
    }
    // 23505 = unique_violation in PostgreSQL (version already taken).
    if (code === "23505") {
      const { version_major, version_minor, version_patch } = validation.value;
      error(409, `La version ${version_major}.${version_minor}.${version_patch} existe déjà.`);
    }
    throw err;
  }
  return json({ succès: true });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
  const { id } = params;
  if (!id || !isValidIdParam(id)) {
    error(400, "Paramètre 'id' invalide");
  }

  const entryId = Number(id);
  const deleted = await withAdminWriteAccess(locals, "admin:changelog:delete", (trx) =>
    deleteChangelogEntry(entryId, trx),
  );
  // Storage cannot roll back. Wait for the database commit and release the admin write lock first.
  if (deleted) {
    await deleteAllChangelogMedia(entryId).catch(() => {
      console.error(`Échec de la suppression des médias du changelog ${entryId}`);
    });
  }
  return new Response(null, { status: 204 });
};
