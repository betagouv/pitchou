import { createHash, randomBytes } from "node:crypto";

import type { Knex } from "knex";

import { getSessionUser } from "./users.ts";
import type { SessionUser, UserId } from "@pitchou/types/permissions.ts";

import { directDatabaseConnection } from "./database.ts";

// Opaque session token carried in a cookie; the DB only ever stores its sha256
// hash, so a DB read-leak can't be replayed as a cookie. The session records
// authentication (who the user is); each app layers its own authorization on top.

export const SESSION_COOKIE_NAME = "pitchou_session";

/** Staging and production can share a parent domain, but must never share a cookie. */
export function sessionCookieName(): string {
  return process.env.PUBLIC_PITCHOU_ENV === "staging"
    ? "pitchou_staging_session"
    : SESSION_COOKIE_NAME;
}

// Sliding 7-day window, independent of the identity provider's own SSO session.
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

// Renewing on every request would mean a DB write per request; throttle so a
// session slides at most about once per hour.
const RENEW_THROTTLE_SECONDS = 60 * 60;

type SessionRow = {
  id: string;
  user_id: UserId;
  id_token: string | null;
  date_expired: Date;
};

export type Session = SessionUser & { idToken: string | null };
type NewSession = { userId: UserId; email: string; name: string; idToken: string | null };

/**
 * Both apps must use the same parent domain to share sessions across subdomains.
 * Leave unset only when both apps use the same hostname, such as localhost.
 */
export function sessionCookieDomain(): string | undefined {
  return process.env.SESSION_COOKIE_DOMAIN?.trim().replace(/^\./u, "") || undefined;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function expiryFromNow(): Date {
  return new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
}

export async function createSession(
  session: NewSession,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<string> {
  const token = await createSessionIfActive(session, databaseConnection);
  if (!token) throw new Error("Cannot create a session without an active account");
  return token;
}

export async function createSessionIfActive(
  { userId, email, name, idToken }: NewSession,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<string | null> {
  return databaseConnection.transaction(async (trx) => {
    // Disabling an account updates this row before deleting its sessions.
    const account = await trx("auth_user")
      .where({ id: userId, active: true })
      .forShare()
      .first("id");
    if (!account) return null;

    const token = randomBytes(32).toString("base64url");
    await trx("session").insert({
      id: hashToken(token),
      user_id: userId,
      email,
      name,
      id_token: idToken,
      date_expired: expiryFromNow(),
    });
    return token;
  });
}

export async function readSession(
  token: string,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<Session | null> {
  const id = hashToken(token);
  const row = await databaseConnection<SessionRow>("session")
    .select("user_id", "id_token", "date_expired")
    .where({ id })
    .andWhere("date_expired", ">", databaseConnection.raw("statement_timestamp()"))
    .first();

  if (!row) return null;
  const user = await getSessionUser(row.user_id, databaseConnection);
  if (!user) return null;

  // Renew only when due, and check expiry again after locking the row.
  const slideThreshold = new Date(
    Date.now() + (SESSION_TTL_SECONDS - RENEW_THROTTLE_SECONDS) * 1000,
  );
  if (row.date_expired < slideThreshold) {
    await databaseConnection.transaction(async (trx) => {
      const session = await trx("session").where({ id }).forUpdate().skipLocked().first("id");
      if (!session) return;
      await trx("session")
        .where({ id })
        .andWhere("date_expired", ">", trx.raw("clock_timestamp()"))
        .andWhere("date_expired", "<", slideThreshold)
        .update({ date_expired: expiryFromNow() });
    });
  }

  return { ...user, idToken: row.id_token };
}

/** Deletes the session and returns its stored id_token (for the logout id_token_hint). */
export async function deleteSession(
  token: string,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<string | null> {
  const [row] = await databaseConnection<SessionRow>("session")
    .where({ id: hashToken(token) })
    .del()
    .returning("id_token");
  return row?.id_token ?? null;
}

export async function deleteExpiredSessions(
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<number> {
  return databaseConnection("session")
    .where("date_expired", "<", databaseConnection.fn.now())
    .del();
}
