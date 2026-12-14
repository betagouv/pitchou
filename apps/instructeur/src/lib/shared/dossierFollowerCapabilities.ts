import { json } from "#lib/shared/http.ts";
import type { StringValues } from "@pitchou/types/tools.d.ts";
import type {
  AssignmentAuthorization,
  DossierAssignment,
  DossierFollowerCandidate,
  PitchouInstructeurCapabilities,
} from "@pitchou/types/capabilities.ts";

const dossierIdURLParam = ":dossierId";

export function createDossierFollowerCapabilities(
  capURLs: StringValues<
    Pick<
      PitchouInstructeurCapabilities,
      "listDossierFollowerCandidates" | "getDossierAssignment" | "updateDossierFollowers"
    >
  >,
): Pick<
  Partial<PitchouInstructeurCapabilities>,
  "listDossierFollowerCandidates" | "getDossierAssignment" | "updateDossierFollowers"
> {
  const listURL = capURLs.listDossierFollowerCandidates;
  const assignmentURL = capURLs.getDossierAssignment;
  const updateURL = capURLs.updateDossierFollowers;

  return {
    listDossierFollowerCandidates:
      listURL && listURL.includes(dossierIdURLParam)
        ? async (dossierId) => {
            const candidates: DossierFollowerCandidate[] | undefined = await json(
              listURL.replace(dossierIdURLParam, String(dossierId)),
              { headers: { Accept: "application/json" } },
            );
            if (!candidates) {
              throw new TypeError(`Aucun instructeur trouvé pour le dossier '${dossierId}'`);
            }
            return candidates;
          }
        : undefined,
    getDossierAssignment: assignmentURL?.includes(dossierIdURLParam)
      ? async (dossierId) => {
          const assignment = await json<DossierAssignment>(
            assignmentURL.replace(dossierIdURLParam, String(dossierId)),
            { headers: { Accept: "application/json" } },
          );
          if (!assignment) throw new TypeError("Attribution du dossier introuvable.");
          return assignment;
        }
      : undefined,
    updateDossierFollowers:
      updateURL && updateURL.includes(dossierIdURLParam)
        ? (dossierId, update) =>
            json<AssignmentAuthorization>(updateURL.replace(dossierIdURLParam, String(dossierId)), {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(update),
            })
        : undefined,
  };
}
