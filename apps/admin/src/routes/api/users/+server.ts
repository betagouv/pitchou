import { readJsonObject } from "#lib/server/requestValidation.ts";
import { json } from "@sveltejs/kit";
import { listUsers, saveUser } from "@pitchou/server/administration.ts";
import { parseUser, saveAdministration } from "#lib/server/administration.ts";
import { withAdminWriteAccess } from "#lib/server/writeAccess.ts";
import type { RequestHandler } from "./$types";
export const GET: RequestHandler = async () => json(await listUsers());
export const POST: RequestHandler = async ({ request, locals }) => {
  const input = parseUser(await readJsonObject(request));
  return json(
    await saveAdministration(() =>
      withAdminWriteAccess(locals, "users:manage", (trx, actor) => saveUser(actor.id, input, trx)),
    ),
  );
};
