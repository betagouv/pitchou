import { listDossierAssignments } from "@pitchou/server/administration.ts";
import { getDossierDetailForAdmin } from "@pitchou/server/database/dossier_admin_list.ts";
import { listOnagreDossierNotes } from "@pitchou/server/onagre/dossierNotes.ts";

import type { AdminDossierDetail } from "#lib/actions/adminDossiers.ts";
import { readAdminDossierUserAccess } from "#lib/server/dossierAccess.ts";
import { parseDossierId, throwHttpErrorForAdminDossier } from "#lib/server/dossierValidation.ts";
import { simulatableChamps, simulationAllowed } from "#lib/server/simulation.ts";
import { speciesSimulationGroups } from "#lib/server/simulateSpecies.ts";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals }) => {
  const dossierId = parseDossierId(params.dossierId);

  try {
    const detail = await getDossierDetailForAdmin(dossierId);
    return {
      assignments: await listDossierAssignments(dossierId),
      userAccess: await readAdminDossierUserAccess(dossierId, locals),
      onagreNotes: await listOnagreDossierNotes(dossierId),
      detail: JSON.parse(JSON.stringify(detail)) as AdminDossierDetail,
      // Outside production only: the panel is not even sent to the browser there.
      simulation: simulationAllowed()
        ? { champs: simulatableChamps, speciesGroups: await speciesSimulationGroups(dossierId) }
        : undefined,
    };
  } catch (err) {
    throwHttpErrorForAdminDossier(err);
  }
};
