import { error, fail } from "@sveltejs/kit";
import {
  decideRapprochement,
  getRapprochementProjet,
  parseRapprochementDecision,
} from "@pitchou/server/onagre/rapprochement.ts";
import { withAdminWriteAccess } from "#lib/server/writeAccess.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params }) => {
  const projet = await getRapprochementProjet(params.projetId);
  if (!projet) error(404, "Projet Onagre introuvable");
  return { projet };
};

export const actions: Actions = {
  default: async ({ request, locals, params }) => {
    const form = await request.formData();
    try {
      const decision = parseRapprochementDecision(form);
      await withAdminWriteAccess(locals, "admin:access", (trx, actor) =>
        decideRapprochement(actor.id, params.projetId, decision, trx),
      );
      return { saved: true };
    } catch (cause) {
      if (!(cause instanceof TypeError)) throw cause;
      return fail(400, { message: cause.message });
    }
  },
};
