import { dispatchAssignmentEmailsAfterCommit } from "@pitchou/server/dossierNotificationEmails.ts";
import { error, json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { requireDossierWriteAccess, requireUserId } from "#lib/server/auth.ts";
import { readJsonObject, rejectUnknownProperties } from "#lib/server/requestValidation.ts";
import { directDatabaseConnection as db } from "@pitchou/server/database.ts";
import {
  listDossierFollowerCandidates,
  updateDossierFollowers,
} from "@pitchou/server/database/relation_suivi.ts";
import { logDossierActions } from "@pitchou/server/database/action_dossier.ts";
import { getUserById } from "@pitchou/server/database/personne.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

import {
  listInstructionGroups,
  updateInstructionGroups,
} from "@pitchou/server/dossierRouting/instructionGroups.ts";
import type { InstructionGroupUpdate } from "@pitchou/types/capabilities.ts";

function parseGroups(value: unknown): InstructionGroupUpdate {
  if (!value || typeof value !== "object" || Array.isArray(value)) error(400, "Groupes invalides.");
  const groups = value as Record<string, unknown>;
  rejectUnknownProperties(groups, new Set(["ids", "version"]));
  const { ids, version } = groups;
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.some((id) => typeof id !== "string" || !id) ||
    new Set(ids).size !== ids.length ||
    typeof version !== "string" ||
    !version
  ) {
    error(400, "Sélectionnez au moins un groupe instructeur valide.");
  }
  return { ids, version };
}

function parseDossierId(raw: string): DossierId {
  const dossierId = Number(raw);
  if (!Number.isInteger(dossierId) || dossierId <= 0) {
    error(400, "dossierId invalide");
  }
  return dossierId as DossierId;
}

function parsePersonneEmails(value: Record<string, unknown>): string[] {
  if (
    !Array.isArray(value.personneEmails) ||
    value.personneEmails.some((email) => typeof email !== "string" || email.length === 0)
  ) {
    error(400, "La propriété 'personneEmails' doit être un tableau d'adresses email.");
  }
  if (new Set(value.personneEmails).size !== value.personneEmails.length) {
    error(400, "La propriété 'personneEmails' ne doit pas contenir de doublons.");
  }
  return value.personneEmails;
}

export const GET: RequestHandler = async ({ params, locals, url }) => {
  const userId = requireUserId(locals);
  const dossierId = parseDossierId(params.dossierId!);
  return db.transaction(
    async (trx) => {
      const followers = await listDossierFollowerCandidates(userId, dossierId, trx);
      if (!followers) error(403, "Accès au dossier refusé.");
      if (url.searchParams.get("includeGroups") !== "true") return json(followers);
      return json({ followers, ...(await listInstructionGroups(trx, dossierId)) });
    },
    { readOnly: true, isolationLevel: "repeatable read" },
  );
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
  const userId = requireUserId(locals);
  const dossierId = parseDossierId(params.dossierId!);
  const body = await readJsonObject(request);
  rejectUnknownProperties(body, new Set(["personneEmails", "groups"]));
  const groups = body.groups === undefined ? undefined : parseGroups(body.groups);
  const personneEmails =
    groups && body.personneEmails === undefined ? undefined : parsePersonneEmails(body);

  await db.transaction(async (transaction) => {
    await requireDossierWriteAccess(dossierId, userId, transaction);
    // Follower choices belong to the groups visible when the dialog was opened.
    // Apply them before a transfer can remove the actor's own instruction access.
    if (personneEmails) {
      const updated = await updateDossierFollowers(userId, dossierId, personneEmails, transaction);
      if (!updated) {
        error(403, "Une personne sélectionnée n'appartient pas au groupe instructeur du dossier.");
      }
      const actor = await getUserById(userId, transaction);
      await logDossierActions(
        [
          ...updated.added.map((follower) => ({
            dossier: dossierId,
            type: "dossier_suivi",
            data: {
              follower,
              // "à la demande de" when someone else assigned the follower.
              requested_by: actor?.email && actor.email !== follower ? actor.email : null,
            },
            author_personne: actor?.id ?? null,
          })),
          ...updated.removed.map((follower) => ({
            dossier: dossierId,
            type: "dossier_suivi_termine",
            data: { follower },
            author_personne: actor?.id ?? null,
          })),
        ],
        transaction,
        // Assigning several followers at once is a single act for the instructeur,
        // whatever the number of historique entries it produces.
        {
          type: "assignDossierFollowers",
          details: {
            dossierId,
            followerCount: personneEmails.length,
            addedPersonneEmails: updated.added,
            removedPersonneEmails: updated.removed,
          },
        },
      );
    }
    if (groups) {
      const result = await updateInstructionGroups(transaction, userId, dossierId, groups);
      if (result === "stale") error(409, "Les groupes ont changé.");
      if (result === "invalid") error(400, "Sélection de groupes invalide.");
    }
  });
  await dispatchAssignmentEmailsAfterCommit(dossierId);
  return new Response(null, { status: 204 });
};
