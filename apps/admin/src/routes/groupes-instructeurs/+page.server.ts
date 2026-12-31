import { loadGroupDirectory } from "./directory.server.ts";
import { fail, isHttpError } from "@sveltejs/kit";
import { saveGroup } from "@pitchou/server/administration.ts";
import { parseGroup } from "#lib/server/administration.ts";
import { withAdminWriteAccess } from "#lib/server/writeAccess.ts";
import type { Actions, PageServerLoad } from "./$types";
export const load: PageServerLoad = ({ depends }) => {
  depends("admin:directory", "admin:dossiers");
  return loadGroupDirectory();
};
export const actions: Actions = {
  default: async ({ request, locals }) => {
    const form = await request.formData();
    try {
      if (!form.get("previewToken"))
        throw new TypeError("Vérifiez les affectations avant d’enregistrer");
      const input = parseGroup({
        id: form.get("id") || undefined,
        name: form.get("name"),
        active: form.get("active") === "on",
        rules: JSON.parse(String(form.get("rules") ?? "[]")),
        previewToken: form.get("previewToken") || undefined,
        members: form.getAll("members").map(Number),
      });
      await withAdminWriteAccess(locals, "groups:manage", (trx, actor) =>
        saveGroup(actor.id, input, trx),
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
