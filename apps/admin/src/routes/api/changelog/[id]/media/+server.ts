import { withAdminWriteAccess } from "#lib/server/writeAccess.ts";
import type { Knex } from "knex";
import { error, json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { getChangelogEntry, isValidIdParam } from "@pitchou/server/database/changelog.ts";
import {
  cleanupChangelogMediaOrphans,
  registerChangelogMediaUpload,
} from "@pitchou/server/changelogMedia.ts";
import { readSingleUpload, throwUploadedFichierHttpError } from "#lib/server/uploadedFichier.ts";

async function existingEntryId(idParam: string | undefined, trx: Knex.Transaction) {
  if (!idParam || !isValidIdParam(idParam)) {
    error(400, "Paramètre 'id' invalide");
  }
  const entry = await getChangelogEntry(Number(idParam), trx);
  if (!entry) {
    error(404, "Entrée de changelog introuvable");
  }
  return { id: Number(idParam), entry };
}

/** Registers a media file the browser sent to storage (`{ file: { id, name } }`) and answers its serving URL. */
export const POST: RequestHandler = async ({ request, params, locals }) => {
  const upload = await readSingleUpload(request, locals.user!.id);

  try {
    return await withAdminWriteAccess(locals, "admin:changelog:update", async (trx) => {
      const { id } = await existingEntryId(params.id, trx);
      return json({ url: await registerChangelogMediaUpload(id, upload) }, { status: 201 });
    });
  } catch (err) {
    if (err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError")) {
      return new Response(null, { status: 504 });
    }
    throwUploadedFichierHttpError(err);
  }
};

/** The editor requests cleanup on entry and exit, using the latest saved state. */
export const DELETE: RequestHandler = async ({ params, locals }) => {
  await withAdminWriteAccess(locals, "admin:changelog:update", async (trx) => {
    const { id, entry } = await existingEntryId(params.id, trx);
    await cleanupChangelogMediaOrphans(id, entry.contenu, entry.updated_at);
  });
  return new Response(null, { status: 204 });
};
