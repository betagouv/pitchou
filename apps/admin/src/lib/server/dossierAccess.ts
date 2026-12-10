import { error } from "@sveltejs/kit";
import { listDossierUserAccess } from "@pitchou/server/administration.ts";
import { directDatabaseConnection } from "@pitchou/server/database.ts";
import { getSessionUserBySessionId } from "@pitchou/server/users.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

export async function readAdminDossierUserAccess(
  dossierId: DossierId,
  { user, sessionReference }: App.Locals,
) {
  if (!user || !sessionReference) error(401, "Authentification requise");

  return directDatabaseConnection.transaction(
    async (transaction) => {
      const actor = (await getSessionUserBySessionId(sessionReference, transaction))?.user;
      if (actor?.id !== user.id || !actor.permissions.includes("admin:access")) {
        error(403, "Permission insuffisante");
      }

      return listDossierUserAccess(dossierId, {
        database: transaction,
        includeCandidates: actor.permissions.includes("groups:manage"),
      });
    },
    { isolationLevel: "repeatable read", readOnly: true },
  );
}
