import { randomBytes } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

// All ProConnect endpoints live under https://PROCONNECT_DOMAIN/api/v2/ (see ProConnect docs).
type Discovery = {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
  end_session_endpoint: string;
  jwks_uri: string;
};

const REDIRECT_PATH = "/auth/callback";
const POST_LOGOUT_PATH = "/auth/login";
const SCOPE = "openid email given_name usual_name";

let discoveryCache: Promise<Discovery> | null = null;
let jwksCache: ReturnType<typeof createRemoteJWKSet> | null = null;

function getDiscovery(): Promise<Discovery> {
  if (!discoveryCache) {
    const url = `https://${requireEnv("PROCONNECT_DOMAIN")}/api/v2/.well-known/openid-configuration`;
    discoveryCache = fetch(url)
      .then(async (res) => {
        if (!res.ok) throw new Error(`ProConnect discovery failed: ${res.status}`);
        return (await res.json()) as Discovery;
      })
      .catch((err) => {
        // Don't cache a failed discovery: let the next attempt retry.
        discoveryCache = null;
        throw err;
      });
  }
  return discoveryCache;
}

function getJwks(jwksUri: string) {
  if (!jwksCache) jwksCache = createRemoteJWKSet(new URL(jwksUri));
  return jwksCache;
}

function redirectUri(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/u, "")}${REDIRECT_PATH}`;
}

/** ProConnect requires state and nonce to be at least 32 characters long. */
export function randomToken(): string {
  return randomBytes(32).toString("hex");
}

export async function buildAuthorizationUrl(
  state: string,
  nonce: string,
  baseUrl: string,
): Promise<string> {
  const { authorization_endpoint } = await getDiscovery();
  // ProConnect rejects any parameter beyond the documented set (error Y000400), so keep this exact.
  const params = new URLSearchParams({
    response_type: "code",
    client_id: requireEnv("PROCONNECT_CLIENT_ID"),
    redirect_uri: redirectUri(baseUrl),
    scope: SCOPE,
    state,
    nonce,
  });
  return `${authorization_endpoint}?${params}`;
}

export type ProConnectUser = {
  email: string;
  name: string;
  idToken: string;
  issuer: string;
  subject: string;
  firstNames: string;
  lastName: string;
};

/**
 * Exchanges the authorization code for tokens, verifies the id_token (and its nonce),
 * then fetches and verifies the signed userinfo JWT. Returns the agent's identity.
 */
export async function exchangeCodeAndFetchUser(
  code: string,
  expectedNonce: string,
  baseUrl: string,
): Promise<ProConnectUser> {
  const discovery = await getDiscovery();
  const clientId = requireEnv("PROCONNECT_CLIENT_ID");
  const jwks = getJwks(discovery.jwks_uri);

  const tokenRes = await fetch(discovery.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(baseUrl),
      client_id: clientId,
      client_secret: requireEnv("PROCONNECT_CLIENT_SECRET"),
    }),
  });
  if (!tokenRes.ok) {
    await tokenRes.body?.cancel().catch(() => undefined);
    throw new Error(`ProConnect token endpoint failed: ${tokenRes.status}`);
  }
  const tokens: unknown = await tokenRes.json().catch(() => undefined);
  if (
    typeof tokens !== "object" ||
    tokens === null ||
    !("access_token" in tokens) ||
    typeof tokens.access_token !== "string" ||
    !tokens.access_token ||
    !("id_token" in tokens) ||
    typeof tokens.id_token !== "string" ||
    !tokens.id_token
  ) {
    throw new Error("ProConnect returned an invalid token response");
  }

  const { payload: idClaims } = await jwtVerify(tokens.id_token, jwks, {
    issuer: discovery.issuer,
    audience: clientId,
  });
  if (idClaims.nonce !== expectedNonce) {
    throw new Error("ProConnect nonce mismatch");
  }

  // userinfo is returned as a signed JWT; verify it and bind it to the id_token subject.
  const userinfoRes = await fetch(discovery.userinfo_endpoint, {
    headers: { authorization: `Bearer ${tokens.access_token}` },
  });
  if (!userinfoRes.ok) {
    throw new Error(`ProConnect userinfo endpoint failed: ${userinfoRes.status}`);
  }
  const { payload: claims } = await jwtVerify(await userinfoRes.text(), jwks, {
    issuer: discovery.issuer,
  });
  if (claims.sub !== idClaims.sub) {
    throw new Error("ProConnect userinfo subject mismatch");
  }

  const email = typeof claims.email === "string" ? claims.email : "";
  if (!email) throw new Error("ProConnect did not return an email");
  const name = [claims.given_name, claims.usual_name]
    .filter((part): part is string => typeof part === "string" && part.length > 0)
    .join(" ");

  if (typeof claims.sub !== "string" || !claims.sub) throw new Error("Missing ProConnect subject");
  return {
    email,
    name,
    idToken: tokens.id_token,
    issuer: discovery.issuer,
    subject: claims.sub,
    firstNames: typeof claims.given_name === "string" ? claims.given_name : "",
    lastName: typeof claims.usual_name === "string" ? claims.usual_name : "",
  };
}

export async function buildLogoutUrl(
  idToken: string,
  state: string,
  baseUrl: string,
): Promise<string> {
  const { end_session_endpoint } = await getDiscovery();
  const params = new URLSearchParams({
    id_token_hint: idToken,
    post_logout_redirect_uri: `${baseUrl.replace(/\/+$/u, "")}${POST_LOGOUT_PATH}`,
    state,
  });
  return `${end_session_endpoint}?${params}`;
}
