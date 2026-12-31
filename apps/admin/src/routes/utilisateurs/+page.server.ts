import { loadUserDirectory } from "./directory.server.ts";
import { fail, isHttpError } from "@sveltejs/kit";
import { saveUser } from "@pitchou/server/administration.ts";
import { parseUser } from "#lib/server/administration.ts";
import { withAdminWriteAccess } from "#lib/server/writeAccess.ts";
import type { Actions, PageServerLoad } from "./$types";
export const load: PageServerLoad = ({ locals, depends }) => {
  depends("admin:directory");
  return loadUserDirectory(locals.user!.permissions);
};
export const actions: Actions = {
  default: async ({ request, locals }) => {
    const form = await request.formData();
    try {
      const input = parseUser({
        id: form.get("id") ? Number(form.get("id")) : undefined,
        email: form.get("email"),
        active: form.get("active") === "on",
        bundles: form.getAll("bundles"),
        grants: form.getAll("grants"),
        exclusions: form.getAll("exclusions"),
        ...(form.has("updateGroups") ? { groupIds: form.getAll("groupIds") } : {}),
      });
      await withAdminWriteAccess(locals, "users:manage", (trx, actor) =>
        saveUser(actor.id, input, trx),
      );
      return { saved: true };
    } catch (cause) {
      if (isHttpError(cause, 401) || isHttpError(cause, 403)) throw cause;
      return fail(400, {
        message: cause instanceof Error ? cause.message : "Enregistrement impossible",
      });
    }
  },
};
