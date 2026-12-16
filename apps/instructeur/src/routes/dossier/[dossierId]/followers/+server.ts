import { authorizationVersion } from "#lib/server/authorizationVersion.ts";
import { dossiersAccessibleToUser } from "@pitchou/server/database/dossier/access.ts";
import {
  dispatchArrivalEmailsAfterCommit,
  dispatchAssignmentEmailsAfterCommit,
} from "@pitchou/server/dossierNotificationEmails.ts";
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
  instructionScope,
  updateInstructionGroups,
} from "@pitchou/server/dossierRouting/instructionGroups.ts";

function parseGroups(ids: unknown): string[] {
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.some((id) => typeof id !== "string" || !id) ||
    new Set(ids).size !== ids.length
  ) {
    error(400, "Sélectionnez au moins un groupe instructeur valide.");
  }
  return ids;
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
      const scope = await instructionScope(trx, dossierId, followers);
      return json({ followers, ...scope });
    },
    { readOnly: true, isolationLevel: "repeatable read" },
  );
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
  const userId = requireUserId(locals);
  const dossierId = parseDossierId(params.dossierId!);
  const body = await readJsonObject(request);
  rejectUnknownProperties(body, new Set(["personneEmails", "groups", "version"]));
  const groups = body.groups === undefined ? undefined : parseGroups(body.groups);
  const personneEmails =
    groups && body.personneEmails === undefined ? undefined : parsePersonneEmails(body);

  const { version } = body;
  // Only older follower-only clients may omit the dialog version.
  if ((groups || version !== undefined) && (typeof version !== "string" || !version))
    error(400, "Version de l’attribution invalide.");

  const result = await db.transaction(async (transaction) => {
    await requireDossierWriteAccess(dossierId, userId, transaction);
    let scope;
    if (version !== undefined) {
      const followers = await listDossierFollowerCandidates(userId, dossierId, transaction);
      if (!followers) error(403, "Accès au dossier refusé.");
      scope = await instructionScope(transaction, dossierId, followers);
      if (scope.version !== version) error(409, "L’attribution a changé.");
    }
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
    if (!groups || !scope) return;
    const previous = await authorizationVersion(transaction, locals.user!);
    const updated = await updateInstructionGroups(transaction, userId, dossierId, scope, groups);
    if (!updated) error(400, "Sélection de groupes invalide.");
    const access = await dossiersAccessibleToUser(dossierId, userId, transaction);
    const current =
      access.get(dossierId) === "complet"
        ? await authorizationVersion(transaction, locals.user!)
        : null;
    return { ...updated, authorization: { previous, current } };
  });
  if (!result) {
    await dispatchAssignmentEmailsAfterCommit(dossierId);
    return new Response(null, { status: 204 });
  }
  // The committed outbox is retried by the worker. Refresh access immediately
  // even when a group has many recipients or the provider is slow.
  if (personneEmails) void dispatchAssignmentEmailsAfterCommit(dossierId);
  if (result.hasArrivals) void dispatchArrivalEmailsAfterCommit(dossierId);
  return json(result.authorization);
};
