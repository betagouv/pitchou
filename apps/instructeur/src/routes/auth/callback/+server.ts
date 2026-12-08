import { canReadDossiers } from "#lib/server/dossierEntry.ts";
import { error, redirect } from "@sveltejs/kit";
import { connectUser, getSessionUser, IdentityEmailConflictError } from "@pitchou/server/users.ts";
import { createSessionIfActive } from "@pitchou/server/session.ts";
import { sanitizeInternalPath } from "@pitchou/server/redirect.ts";

import { exchangeCodeAndFetchUser } from "#lib/server/proconnect.ts";
import { isSettingsPath } from "#lib/server/redirect.ts";
import { readTransaction, clearTransaction, setSessionCookie } from "#lib/server/session.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url, cookies }) => {
  const tx = await readTransaction(cookies);
  clearTransaction(cookies);

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!tx || !code || !state || state !== tx.state) {
    error(400, "Échec de l'authentification ProConnect (état invalide ou expiré).");
  }

  let user;
  try {
    user = await exchangeCodeAndFetchUser(code, tx.nonce);
  } catch {
    console.error("ProConnect callback failed");
    error(502, "Échec de l'authentification ProConnect.");
  }

  // Record every successful login, including accounts awaiting administrator approval.
  const account = await connectUser(user).catch((cause: unknown) => {
    if (cause instanceof IdentityEmailConflictError) error(409, cause.message);
    throw cause;
  });
  if (!account.active) redirect(303, "/auth/acces-refuse?reason=disabled");
  const token = await createSessionIfActive({
    userId: account.id,
    email: user.email,
    name: user.name,
    idToken: user.idToken,
  });
  if (!token) redirect(303, "/auth/acces-refuse?reason=disabled");
  setSessionCookie(cookies, token);

  const redirectTo = sanitizeInternalPath(tx.redirectTo);
  if (isSettingsPath(redirectTo)) redirect(303, redirectTo);
  const sessionUser = await getSessionUser(account.id);
  if (!(await canReadDossiers(sessionUser))) {
    redirect(303, "/auth/acces-refuse");
  }

  redirect(303, redirectTo);
};
