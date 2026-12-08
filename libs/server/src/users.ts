import type { Knex } from "knex";
import { directDatabaseConnection as database } from "./database/connection.ts";
import {
  effectivePermissions,
  type AuthUser,
  type SessionUser,
  type UserId,
} from "@pitchou/types/permissions.ts";

export async function getUser(
  id: UserId,
  db: Knex.Transaction | Knex = database,
): Promise<AuthUser | undefined> {
  return db("auth_user").where({ id }).first();
}

type SessionUserRow = AuthUser & {
  bundles: string[];
  grants: string[];
  exclusions: string[];
  groupes: SessionUser["groupes"];
};

type SessionAccountRow = SessionUserRow & {
  id_token: string | null;
  date_expired: Date;
};

function selectSessionUsers<Row extends SessionUserRow>(db: Knex.Transaction | Knex) {
  // Read the account, permissions and group membership from the same database snapshot.
  return db<Row>("auth_user")
    .select(
      "auth_user.*",
      db.raw(`array(
        select bundle from auth_permission_bundle where user_id = auth_user.id order by bundle
      ) as bundles`),
      db.raw(`array(
        select permission from auth_permission where user_id = auth_user.id order by permission
      ) as grants`),
      db.raw(`array(
        select permission from auth_permission_exclusion
        where user_id = auth_user.id order by permission
      ) as exclusions`),
      db.raw(`coalesce((
        select json_agg(json_build_object('id', g.id, 'name', g.name) order by g.name, g.id)
        from user_groupe m join groupe_instructeurs g on g.id = m.groupe_instructeurs
        where m.user_id = auth_user.id and g.active
      ), '[]'::json) as groupes`),
    )
    .where("auth_user.active", true);
}

function toSessionUser({
  bundles,
  grants,
  exclusions,
  ...user
}: SessionUserRow): SessionUser | null {
  if (!user.email) return null;
  return {
    ...user,
    email: user.email,
    name: [user.first_names, user.last_name].filter(Boolean).join(" "),
    permissions: effectivePermissions(bundles, grants, exclusions),
  };
}

export async function getSessionUser(
  id: UserId,
  db: Knex.Transaction | Knex = database,
): Promise<SessionUser | null> {
  const row = await selectSessionUsers<SessionUserRow>(db).where("auth_user.id", id).first();
  return row ? toSessionUser(row) : null;
}

export async function getSessionUserBySessionId(id: string, db: Knex.Transaction | Knex) {
  const row = await selectSessionUsers<SessionAccountRow>(db)
    .join("session", "session.user_id", "auth_user.id")
    .select("session.id_token", "session.date_expired")
    .where("session.id", id)
    .andWhere("session.date_expired", ">", db.raw("statement_timestamp()"))
    .first();
  if (!row) return null;

  const { id_token, date_expired, ...account } = row;
  const user = toSessionUser(account);
  return user ? { user, idToken: id_token, dateExpired: date_expired } : null;
}

export type LoginIdentity = {
  issuer: string;
  subject: string;
  email: string;
  firstNames: string;
  lastName: string;
};

export class IdentityEmailConflictError extends Error {
  override name = "IdentityEmailConflictError";

  constructor() {
    super(
      "Cette adresse e-mail est déjà associée à un autre compte ou à une autre identité ProConnect. Contactez un administrateur.",
    );
  }
}

export async function connectUser(identity: LoginIdentity, db: Knex = database): Promise<AuthUser> {
  const login = db.transaction(async (trx) => {
    await trx.raw("select pg_advisory_xact_lock(2105102026)");
    const email = identity.email.trim().toLowerCase();
    const binding = await trx("auth_identity")
      .where({ issuer: identity.issuer, subject: identity.subject })
      .first();
    const emailOwner = await trx("auth_user").whereRaw("lower(email) = ?", [email]).first();
    if (emailOwner) {
      const emailConflict = binding
        ? emailOwner.id !== binding.user_id
        : Boolean(await trx("auth_identity").where({ user_id: emailOwner.id }).first("user_id"));
      if (emailConflict) throw new IdentityEmailConflictError();
    }
    let user = binding ? await getUser(binding.user_id, trx) : emailOwner;
    if (!user) {
      [user] = await trx("auth_user")
        .insert({ email, first_names: identity.firstNames, last_name: identity.lastName })
        .returning("*");
    }
    if (!binding)
      await trx("auth_identity").insert({
        issuer: identity.issuer,
        subject: identity.subject,
        user_id: user.id,
      });
    const [updated] = await trx("auth_user")
      .where({ id: user.id })
      .update({
        email,
        first_names: identity.firstNames,
        last_name: identity.lastName,
        first_login_at: user.first_login_at ?? trx.fn.now(),
        last_login_at: trx.fn.now(),
      })
      .returning("*");
    return updated;
  });

  return login.catch((cause: unknown) => {
    if (
      cause instanceof Error &&
      "code" in cause &&
      cause.code === "23505" &&
      "constraint" in cause &&
      cause.constraint === "auth_user_email_unique"
    ) {
      throw new IdentityEmailConflictError();
    }
    throw cause;
  });
}
