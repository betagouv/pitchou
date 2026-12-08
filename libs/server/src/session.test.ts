import type { UserId } from "@pitchou/types/permissions.ts";
vi.mock("./users.ts", () => ({
  getSessionUser: vi.fn(async () => ({ email: "a@b.fr", name: "Nom" })),
}));
import { createHash } from "node:crypto";

import { describe, it, expect, vi } from "vitest";

import {
  createSession,
  createSessionIfActive,
  readSession,
  deleteSession,
  deleteExpiredSessions,
  SESSION_TTL_SECONDS,
} from "./session.ts";
import { fakeDatabase } from "./database/fakeDatabase.ts";
import { getSessionUser } from "./users.ts";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

describe("createSession", () => {
  const newSession = {
    userId: 1 as UserId,
    email: "agent@pitchou.test",
    name: "Agent Test",
    idToken: "id-token-xyz",
  };

  const activeAccountDatabase = () =>
    fakeDatabase()
      .selectResolvesForTable("auth_user", [{ id: newSession.userId }])
      .build();

  it("locks the active account before inserting its session", async () => {
    const db = activeAccountDatabase();
    await createSession(newSession, db.knex);
    expect(db.transaction).toHaveBeenCalledOnce();
    expect(db.table.mock.calls).toEqual([["auth_user"], ["session"]]);
    expect(db.where).toHaveBeenCalledWith({ id: newSession.userId, active: true });
    expect(db.forShare).toHaveBeenCalledBefore(db.insert);
    expect(db.insert).toHaveBeenCalledOnce();
  });

  it("does not insert a session if no active account matches", async () => {
    const db = fakeDatabase().build();
    expect(await createSessionIfActive(newSession, db.knex)).toBeNull();
    expect(db.insert).not.toHaveBeenCalled();
  });

  // Security contract: the cookie carries the raw token, the DB only ever stores
  // its sha256 hash, so a DB read-leak can't be replayed as a cookie.
  it("returns the raw token but stores only its sha256 hash", async () => {
    const db = activeAccountDatabase();
    const token = await createSession(newSession, db.knex);
    const inserted = db.insert.mock.calls[0][0] as { id: string };
    expect(inserted.id).toBe(sha256(token));
    expect(inserted.id).not.toBe(token);
  });

  it("returns a URL-safe token with at least 128 bits of entropy", async () => {
    const db = activeAccountDatabase();
    const token = await createSession(newSession, db.knex);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/u);
    // 32 random bytes ≈ 43 base64url chars, well above the ~22-char / 128-bit floor.
    expect(token.length).toBeGreaterThanOrEqual(43);
  });

  it("generates a distinct token on every call (100 samples, all unique)", async () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const db = activeAccountDatabase();
      tokens.add(await createSession(newSession, db.knex));
    }
    expect(tokens.size).toBe(100);
  });

  it("stores the identity and a future expiry", async () => {
    const db = activeAccountDatabase();
    const before = Date.now();
    await createSession(newSession, db.knex);
    const inserted = db.insert.mock.calls[0][0] as {
      email: string;
      name: string;
      id_token: string | null;
      date_expired: Date;
    };
    expect(inserted.email).toBe("agent@pitchou.test");
    expect(inserted.name).toBe("Agent Test");
    expect(inserted.id_token).toBe("id-token-xyz");
    expect(inserted.date_expired.getTime()).toBeGreaterThan(before);
  });

  it("accepts a null id_token", async () => {
    const db = activeAccountDatabase();
    await createSession({ userId: 1 as UserId, email: "a@b.fr", name: "", idToken: null }, db.knex);
    const inserted = db.insert.mock.calls[0][0] as { id_token: string | null };
    expect(inserted.id_token).toBeNull();
  });
});

describe("readSession", () => {
  const token = "raw-token";
  const withSession = (dateExpired = new Date(Date.now() + SESSION_TTL_SECONDS * 1000)) =>
    fakeDatabase()
      .selectResolves([
        { id: sha256(token), user_id: 1, id_token: "tok", date_expired: dateExpired },
      ])
      .build();

  it("looks the row up by the hashed token and guards on expiry", async () => {
    const db = withSession();
    await readSession(token, db.knex);
    expect(db.where).toHaveBeenCalledWith({ id: sha256(token) });
    expect(db.andWhere).toHaveBeenCalledWith("date_expired", ">", "statement_timestamp()");
  });

  it("returns the identity for a recent session without extending it", async () => {
    const db = withSession();
    const session = await readSession(token, db.knex);
    expect(session).toEqual({ email: "a@b.fr", name: "Nom", idToken: "tok" });
    expect(db.update).not.toHaveBeenCalled();
  });

  it("locks a session due for renewal and checks expiry again before extending it", async () => {
    const db = withSession(new Date(Date.now() + 60_000));
    await readSession(token, db.knex);
    expect(db.skipLocked).toHaveBeenCalledBefore(db.update);
    expect(db.andWhere).toHaveBeenCalledWith("date_expired", ">", "clock_timestamp()");
    expect(db.andWhere).toHaveBeenCalledWith("date_expired", "<", expect.any(Date));
    expect(db.update).toHaveBeenCalledTimes(1);
    const updated = db.update.mock.calls[0][0] as { date_expired: Date };
    expect(updated.date_expired).toBeInstanceOf(Date);
  });

  it("does not extend a session without an active account", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null);
    const db = withSession(new Date(Date.now() + 60_000));
    expect(await readSession(token, db.knex)).toBeNull();
    expect(db.update).not.toHaveBeenCalled();
  });

  it("returns null and never slides when no live session matches", async () => {
    const db = fakeDatabase().selectResolves([]).build();
    const session = await readSession(token, db.knex);
    expect(session).toBeNull();
    expect(db.update).not.toHaveBeenCalled();
  });
});

describe("deleteSession", () => {
  const token = "raw-token";

  it("deletes the row keyed by the hashed token and returns its id_token", async () => {
    const db = fakeDatabase()
      .deleteReturning([{ id_token: "stored-id-token" }])
      .build();
    const idToken = await deleteSession(token, db.knex);
    expect(db.where).toHaveBeenCalledWith({ id: sha256(token) });
    expect(db.delete).toHaveBeenCalledTimes(1);
    expect(idToken).toBe("stored-id-token");
  });

  it("returns null when nothing was deleted", async () => {
    const db = fakeDatabase().deleteReturning([]).build();
    expect(await deleteSession(token, db.knex)).toBeNull();
  });

  it("returns null when the deleted row had no id_token", async () => {
    const db = fakeDatabase()
      .deleteReturning([{ id_token: null }])
      .build();
    expect(await deleteSession(token, db.knex)).toBeNull();
  });
});

describe("deleteExpiredSessions", () => {
  it("deletes rows past their expiry and returns the count", async () => {
    const db = fakeDatabase().deleteResolves(3).build();
    const count = await deleteExpiredSessions(db.knex);
    expect(db.where).toHaveBeenCalledWith("date_expired", "<", "now()");
    expect(db.delete).toHaveBeenCalledTimes(1);
    expect(count).toBe(3);
  });
});
