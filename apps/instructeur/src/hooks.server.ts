import { canReadDossiers } from "#lib/server/dossierEntry.ts";
import { handleExternalApi, isExternalApiPath } from "#lib/server/externalApi.ts";
import { withSentryResponseStatus } from "@pitchou/common/sentryResponse.ts";
import { withPrivateCacheControl } from "@pitchou/server/privateResponse.ts";
import { hasExpectedOrigin } from "@pitchou/server/requestOrigin.ts";
import { readSession } from "@pitchou/server/session.ts";
import { readSessionToken, setSessionCookie } from "#lib/server/session.ts";
import type { Handle, ServerInit } from "@sveltejs/kit/hooks";
import { setupSecretGeoMCE } from "@pitchou/server/database/capability_geomce.ts";
import { sequence } from "@sveltejs/kit/hooks";
import * as Sentry from "@sentry/sveltekit";
if (!process.env.PUBLIC_SITE_URL_PITCHOU) {
  throw new TypeError(`Variable d'environnement PUBLIC_SITE_URL_PITCHOU manquante`);
}

console.log("NODE_ENV", process.env.NODE_ENV);

export const init: ServerInit = () => {
  // Start initialization without making requests wait for the database.
  void setupSecretGeoMCE().catch(() => {
    console.error("Échec de l’initialisation de l’accès GeoMCE.");
  });
};

const STATIC_PREFIXES = ["/_app/", "/docs/", "/data/"];

const requestLogger: Handle = async ({ event, resolve }) => {
  const start = Date.now();
  const response = await resolve(event);

  const path = event.url.pathname;
  const isStatic = STATIC_PREFIXES.some((p) => path.startsWith(p));

  if (!isStatic) {
    console.log(`${event.request.method} ${path} ${response.status} ${Date.now() - start}ms`);
  }

  return response;
};

export const handleError = Sentry.handleErrorWithSentry();

const authenticate: Handle = async ({ event, resolve }) => {
  const token = readSessionToken(event.cookies);
  const session = token ? await readSession(token) : null;
  event.locals.user = session ? (({ idToken, ...user }) => user)(session) : null;
  if (token && session) setSessionCookie(event.cookies, token);
  const path = event.url.pathname;
  const isSettings = path === "/parametres" || path.startsWith("/parametres/");
  if (isPublicRoute(path)) return resolve(event);
  if (!session) {
    if (event.request.headers.get("accept")?.includes("text/html"))
      return new Response(null, {
        status: 303,
        headers: {
          location: "/auth/login?redirectTo=" + encodeURIComponent(path + event.url.search),
        },
      });
    return new Response("Authentification requise", { status: 401 });
  }
  if (path !== "/api/session" && !isSettings && !(await canReadDossiers(session))) {
    if (
      ["GET", "HEAD"].includes(event.request.method) &&
      event.request.headers.get("accept")?.includes("text/html")
    )
      return new Response(null, { status: 303, headers: { location: "/auth/acces-refuse" } });
    return new Response("Accès aux dossiers non autorisé", { status: 403 });
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(event.request.method)) {
    if (!hasExpectedOrigin(event.request, event.url, __PITCHOU_ORIGIN__))
      return new Response("Origine de la requête refusée", { status: 403 });
    if (
      !path.startsWith("/api/metriques/") &&
      !isSettings &&
      path !== "/dossiers/export" &&
      path !== "/dossiers/relation-suivis" &&
      path !== "/dossiers/notifications" &&
      !session.permissions.includes("dossier:instruct")
    )
      return new Response("Permission d'instruction requise", { status: 403 });
  }
  return resolve(event);
};

const handlePrivateResponse: Handle = async (input) => {
  const response = await authenticate(input);
  const { locals, url } = input.event;
  const path = url.pathname;
  // Even a public route can refresh the session cookie of a signed-in visitor.
  const isPrivate =
    Boolean(locals.user) ||
    !isPublicRoute(path) ||
    path.startsWith("/auth/") ||
    path === "/api/webhooks/brevo";
  return isPrivate ? withPrivateCacheControl(response) : response;
};

const handleBrowser = withSentryResponseStatus(
  sequence(Sentry.sentryHandle(), requestLogger, handlePrivateResponse),
);
export const handle: Handle = (input) =>
  isExternalApiPath(input.event.url.pathname) || isExternalApiPath(input.event.route.id ?? "")
    ? handleExternalApi(input)
    : handleBrowser(input);

function isPublicRoute(path: string) {
  return (
    path.startsWith("/auth/") ||
    STATIC_PREFIXES.some((p) => path.startsWith(p)) ||
    [
      "/",
      "/connexion",
      "/referentiel-type-impact",
      "/saisie-especes",
      "/preremplissage-derogation",
      "/taxref",
      "/especes-protegees",
      "/bdc-statuts",
      "/stats",
      "/plan-du-site",
      "/accessibilite",
      "/donnees-personnelles",
      "/declaration-accessibilite",
      "/mentions-legales",
      "/politique-confidentialite",
      "/resultats-synchronisation",
      "/declaration-geomce",
      "/api/webhooks/brevo",
      "/api/stats-publiques",
      "/api/aarri",
      "/api/changelog",
    ].includes(path) ||
    path === "/nouveautes" ||
    path.startsWith("/nouveautes/") ||
    path.startsWith("/changelog-media/") ||
    path.startsWith("/favicon") ||
    [
      "/api/activites",
      "/api/especes-protegees",
      "/api/taxref",
      "/api/bdc-statuts",
      "/api/referentiel-type-impact-methode-moyen-de-poursuite",
    ].some((p) => path === p || path.startsWith(p + "/"))
  );
}
