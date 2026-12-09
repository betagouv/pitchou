import { sequence } from "@sveltejs/kit/hooks";
import type { Handle } from "@sveltejs/kit/hooks";
import * as Sentry from "@sentry/sveltekit";

import { withSentryResponseStatus } from "@pitchou/common/sentryResponse.ts";
import { withPrivateCacheControl } from "@pitchou/server/privateResponse.ts";
import { readSession, sessionReference } from "@pitchou/server/session.ts";
import { hasExpectedOrigin } from "@pitchou/server/requestOrigin.ts";

import { readSessionToken, setSessionCookie } from "#lib/server/session.ts";
import { canAccessAdminRoute } from "#lib/server/permissions.ts";

export const handleError = Sentry.handleErrorWithSentry();

// Public assets served without authentication; /docs/* carries the shared DSFR
// styles/scripts, so the login wall can be rendered.
const ASSET_PREFIXES = ["/docs/", "/_app/", "/favicon"];

const authenticate: Handle = async ({ event, resolve }) => {
  const { pathname } = event.url;
  const routeId = event.route.id;

  const token = readSessionToken(event.cookies);
  const session = token ? await readSession(token) : null;
  event.locals.user = session ? (({ idToken, ...user }) => user)(session) : null;
  // Re-set the cookie so its lifetime slides along with the session row.
  if (token && session) {
    event.locals.sessionReference = sessionReference(token);
    setSessionCookie(event.cookies, token);
  }

  // The login flow itself stays reachable without a session.
  if (routeId?.startsWith("/auth/")) {
    return resolve(event);
  }

  const isApi = (routeId ?? pathname).startsWith("/api/");

  if (!event.locals.user) {
    if (isApi) return new Response("Authentification requise", { status: 401 });
    const redirectTo = pathname + event.url.search;
    // SvelteKit can call this hook outside its redirect catch for malformed URLs.
    return new Response(null, {
      status: 302,
      headers: { location: `/auth/login?redirectTo=${encodeURIComponent(redirectTo)}` },
    });
  }

  if (!event.locals.user.permissions.includes("admin:access")) {
    if (isApi) return new Response("Accès refusé", { status: 403 });
    return new Response(null, {
      status: 302,
      headers: { location: "/auth/acces-refuse" },
    });
  }

  if (!canAccessAdminRoute(routeId, event.request.method, event.locals.user.permissions))
    return new Response("Permission insuffisante", { status: 403 });
  if (
    !["GET", "HEAD", "OPTIONS"].includes(event.request.method) &&
    !hasExpectedOrigin(event.request, event.url, __PITCHOU_ORIGIN__)
  )
    return new Response("Origine de la requête refusée", { status: 403 });
  return resolve(event);
};

const handlePrivateResponse: Handle = async (input) => {
  const { event, resolve } = input;
  const routeId = event.route.id;
  if (
    routeId === "/docs/[...path]" ||
    (!routeId && ASSET_PREFIXES.some((prefix) => event.url.pathname.startsWith(prefix)))
  ) {
    return resolve(event);
  }
  return withPrivateCacheControl(await authenticate(input));
};

export const handle = withSentryResponseStatus(
  sequence(Sentry.sentryHandle(), handlePrivateResponse),
);
