import { randomUUID } from "node:crypto";
import type { Handle } from "@sveltejs/kit/hooks";
import type { ExternalApiRequestRequestId } from "@pitchou/types/database/public/ExternalApiRequest.ts";
import {
  admitExternalApiRequest,
  type ExternalApiIdentity,
  type ExternalApiPrincipal,
} from "@pitchou/server/database/externalApi.ts";
import { admitApiKey, apiKeyPattern } from "@pitchou/server/database/externalApi/keys.ts";
import { recordExternalApiRequest } from "@pitchou/server/database/externalApi/requests.ts";
import { verifyExternalApiToken } from "./externalApi/authentication.ts";
import { createExternalApiRateLimiter } from "./externalApi/rateLimit.ts";
import { externalApiRequestTarget } from "./externalApi/requestTarget.ts";
import { apiNotFound, apiProblem, apiUnavailable } from "./externalApi/responses.ts";

export function isExternalApiPath(path: string) {
  const [root, namespace, version] = path.split("/", 3);
  if (root !== "" || !namespace || !version) return false;
  try {
    return decodeURI(namespace) === "api" && decodeURI(version) === "v1";
  } catch {
    return false;
  }
}

function unauthorized(invalid = false) {
  return apiProblem(401, "Authentification requise", {
    "WWW-Authenticate": invalid ? 'Bearer error="invalid_token"' : "Bearer",
  });
}

function limited(retryAfter = "60") {
  return apiProblem(429, "Trop de requêtes", { "Retry-After": retryAfter });
}

async function authenticateCredential(
  token: string,
  identify: (identity: ExternalApiIdentity) => void,
): Promise<ExternalApiPrincipal | Response> {
  if (apiKeyPattern.test(token)) {
    const { admission, key } = await admitApiKey(token);
    if (!key) return unauthorized(true);
    const identity: ExternalApiIdentity =
      key.user_id === null
        ? { kind: "service", clientId: key.client_id, keyId: key.id }
        : { kind: "personal", userId: key.user_id, keyId: key.id };
    identify(identity);
    if (admission !== "admitted") return admission === "limited" ? limited() : unauthorized(true);
    const scopes = new Set(key.scopes);
    if (identity.kind === "service") {
      const clientAdmission = await admitExternalApiRequest(identity.clientId);
      if (clientAdmission !== "admitted")
        return clientAdmission === "limited" ? limited() : unauthorized(true);
    }
    return { ...identity, scopes };
  }
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/u.test(token)) return unauthorized(true);
  const principal = await verifyExternalApiToken(token);
  if (!principal) return unauthorized(true);
  identify({ kind: "service", clientId: principal.clientId });
  const admission = await admitExternalApiRequest(principal.clientId, undefined, true);
  if (admission !== "admitted") return admission === "limited" ? limited() : unauthorized(true);
  return { kind: "service", ...principal };
}

async function resolveProtectedApi(
  { event, resolve }: Parameters<Handle>[0],
  identify: (identity: ExternalApiIdentity) => void,
) {
  const authorization = event.request.headers.get("authorization");
  if (!authorization) return unauthorized();
  if (authorization.length > 8192) return unauthorized(true);
  const token = /^Bearer +([\w.-]+)$/iu.exec(authorization)?.[1];
  if (!token) return unauthorized(true);

  const principal = await authenticateCredential(token, identify);
  if (principal instanceof Response) return principal;
  event.locals.externalApi = principal;

  if (!isExternalApiPath(event.route.id ?? "")) return apiNotFound();

  const response = await resolve(event);
  if (response.status === 405) {
    return apiProblem(405, "Méthode non autorisée", { Allow: response.headers.get("Allow") ?? "" });
  }
  return response;
}

function apiResponse(response: Response, method: string, requestId: string) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Pitchou-Request-Id", requestId);
  return new Response(method === "HEAD" ? null : response.body, {
    status: response.status,
    headers,
  });
}

export function createExternalApiHandler(admit: () => boolean): Handle {
  return async (input) => {
    const { event, resolve } = input;
    event.locals.user = null;
    const requestId = randomUUID() as ExternalApiRequestRequestId;
    const method = event.request.method;
    if (!admit()) return apiResponse(limited("1"), method, requestId);

    const requestedAt = new Date();
    const start = performance.now();
    const isPublic = event.route.id === "/api/v1/docs" || event.route.id === "/api/v1/openapi.json";
    let identity: ExternalApiIdentity | undefined;
    let response: Response;
    try {
      response = isPublic
        ? await resolve(event)
        : await resolveProtectedApi(input, (known) => {
            identity = known;
          });
    } catch {
      response = apiUnavailable();
    }
    const durationMs = Math.round(performance.now() - start);
    const target = externalApiRequestTarget(event);
    try {
      await recordExternalApiRequest({
        requestId,
        requestedAt,
        method,
        ...target,
        status: response.status,
        durationMs,
        identity,
        query: event.locals.externalApiQuery,
      });
    } catch {
      console.error(JSON.stringify({ event: "external_api_request_record_failed", requestId }));
      void response.body?.cancel().catch(() => {});
      response = apiUnavailable();
    }

    console.info(
      JSON.stringify({
        event: "external_api_request",
        requestId,
        clientId: identity?.kind === "service" ? identity.clientId : undefined,
        userId: identity?.kind === "personal" ? identity.userId : undefined,
        keyId: identity?.keyId,
        method,
        route: target.endpoint,
        status: response.status,
        durationMs,
      }),
    );
    return apiResponse(response, method, requestId);
  };
}

export const handleExternalApi = createExternalApiHandler(createExternalApiRateLimiter());
