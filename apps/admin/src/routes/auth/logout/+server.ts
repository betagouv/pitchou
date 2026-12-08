import { error, redirect } from "@sveltejs/kit";

import { hasExpectedOrigin } from "@pitchou/server/requestOrigin.ts";
import { deleteSession } from "@pitchou/server/session.ts";

import { randomToken, buildLogoutUrl } from "#lib/server/proconnect.ts";
import { readSessionToken, clearSessionCookie } from "#lib/server/session.ts";

import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async ({ request, url, cookies }) => {
  if (!hasExpectedOrigin(request, url, __PITCHOU_ORIGIN__))
    error(403, "Origine de la requête refusée");

  const token = readSessionToken(cookies);
  const idToken = token ? await deleteSession(token) : null;
  clearSessionCookie(cookies);

  // Also end the ProConnect session so the next login isn't silently reconnected.
  // If ProConnect is unreachable, our local session is already cleared, so fall back gracefully.
  let logoutUrl = "/auth/login";
  if (idToken) {
    try {
      logoutUrl = await buildLogoutUrl(idToken, randomToken());
    } catch {
      console.error("ProConnect logout URL build failed");
    }
  }

  redirect(303, logoutUrl, { external: true });
};
