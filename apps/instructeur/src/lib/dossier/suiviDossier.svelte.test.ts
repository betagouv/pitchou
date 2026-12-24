import { afterEach, expect, test, vi } from "vitest";
import { store } from "#lib/state/store.svelte.ts";
import { saveAssignment } from "#lib/components/DossierFollowerAssignment/save.ts";
import { reloadAfterAccessChange } from "./commentDraft.ts";
import {
  loadRelationSuivi,
  instructeurFollowsDossier,
  instructeurLeavesDossier,
  queueDossierFollowUpdate,
} from "./suiviDossier.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

vi.mock(import("./commentDraft.ts"), async (original) => ({
  ...(await original()),
  reloadAfterAccessChange: vi.fn(),
}));

const first = 1 as DossierId;
const other = 2 as DossierId;
const email = "reader@example.org";
const follows = (id: DossierId) => [{ personneEmail: email, followedDossierIds: [id] }];
const following = (id: DossierId) => store.followRelations?.get(email)?.has(id) ?? false;

afterEach(() => {
  store.capabilities = {};
  store.followRelations = undefined;
});

test.each([true, false])(
  "a slow read cannot undo a saved follow change, following=%s",
  async (follow) => {
    const slow = Promise.withResolvers<ReturnType<typeof follows>>();
    const list = vi
      .fn()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(follow ? follows(first) : []);
    store.capabilities = {
      listFollowRelations: list,
      updateFollowRelation: vi.fn().mockResolvedValue(undefined),
    };
    store.followRelations = new Map([[email, new Set(follow ? [] : [first])]]);
    const reading = loadRelationSuivi(first);
    expect(list).toHaveBeenCalledOnce();
    await (follow ? instructeurFollowsDossier : instructeurLeavesDossier)(email, first);
    slow.resolve(follow ? [] : follows(first));
    await reading;
    expect(following(first)).toBe(follow);
    expect(list).toHaveBeenCalledTimes(2);
  },
);

test("a pending assignment delays only its own dossier's follower request", async () => {
  const save = Promise.withResolvers<void>();
  const list = vi.fn(async (id: DossierId = first) => follows(id));
  store.capabilities = { listFollowRelations: list };
  const saving = queueDossierFollowUpdate(first, () => save.promise);
  const reading = loadRelationSuivi(first);
  await loadRelationSuivi(other);
  const calls = [...list.mock.calls];
  save.resolve();
  await Promise.all([saving, reading]);
  expect(calls).toEqual([[other]]);
  expect(list.mock.calls).toEqual([[other], [first]]);
  expect(following(first)).toBe(true);
  expect(following(other)).toBe(true);
});

test("a saved follow is readable while its notifications are still loading", async () => {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  store.capabilities = {
    updateFollowRelation: vi.fn().mockResolvedValue(undefined),
    listFollowRelations: async () => follows(first),
    listerNotifications: async () => {
      started.resolve();
      await release.promise;
      return [];
    },
  };
  const saving = instructeurFollowsDossier(email, first);
  await started.promise;
  await loadRelationSuivi(first);
  release.resolve();
  await saving;
  expect(following(first)).toBe(true);
});

test("the newest read wins even if an earlier read finishes last", async () => {
  const slow = Promise.withResolvers<ReturnType<typeof follows>>();
  const list = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValue(follows(first));
  store.capabilities = { listFollowRelations: list };
  const older = loadRelationSuivi(first);
  expect(list).toHaveBeenCalledOnce();
  await loadRelationSuivi(first);
  slow.resolve([]);
  await older;
  expect(list).toHaveBeenCalledTimes(2);
  expect(following(first)).toBe(true);
});

test("a failed save does not prevent the next read from recovering the server state", async () => {
  store.capabilities = { listFollowRelations: async () => follows(first) };
  const saving = queueDossierFollowUpdate(first, async () => {
    throw new Error("offline");
  });
  const reading = loadRelationSuivi(first);
  await expect(saving).rejects.toThrow("offline");
  await reading;
  expect(following(first)).toBe(true);
});

test("a previous session's response cannot repopulate the followers", async () => {
  const slow = Promise.withResolvers<ReturnType<typeof follows>>();
  store.capabilities = { listFollowRelations: () => slow.promise };
  const reading = loadRelationSuivi(first);
  store.capabilities = {};
  slow.resolve(follows(first));
  await reading;
  expect(store.followRelations).toBeUndefined();
});

test("a follower access error still reaches the dossier route", async () => {
  const denied = new Error("Forbidden");
  store.capabilities = { listFollowRelations: vi.fn().mockRejectedValue(denied) };
  await expect(loadRelationSuivi(first)).rejects.toBe(denied);
});

test.each([true, false])(
  "an old queued change cannot run or refresh notifications, follow=%s",
  async (follow) => {
    const pending = Promise.withResolvers<void>();
    const update = vi.fn().mockResolvedValue(undefined);
    store.capabilities = { updateFollowRelation: update };
    const blocking = queueDossierFollowUpdate(first, () => pending.promise);
    await Promise.resolve();
    const queued = (follow ? instructeurFollowsDossier : instructeurLeavesDossier)(email, first);
    const notifications = vi.fn().mockResolvedValue([]);
    store.capabilities = { listerNotifications: notifications };
    pending.resolve();
    await Promise.all([blocking, queued]);
    expect(update).not.toHaveBeenCalled();
    expect(store.followRelations).toBeUndefined();
    expect(notifications).not.toHaveBeenCalled();
  },
);

test("the next session can read and change followers while an old save is pending", async () => {
  const pending = Promise.withResolvers<void>();
  const oldUpdate = vi.fn(() => pending.promise);
  store.capabilities = { updateFollowRelation: oldUpdate };
  const saving = instructeurFollowsDossier(email, first);
  await vi.waitFor(() => expect(oldUpdate).toHaveBeenCalledOnce());
  const list = vi.fn().mockResolvedValue([]);
  const update = vi.fn().mockResolvedValue(undefined);
  const notifications = vi.fn().mockResolvedValue([]);
  store.capabilities = {
    listFollowRelations: list,
    updateFollowRelation: update,
    listerNotifications: notifications,
  };
  store.followRelations = new Map();
  try {
    const reading = loadRelationSuivi(first);
    expect(list).toHaveBeenCalledOnce();
    await reading;
    const changing = instructeurFollowsDossier("new@example.org", first);
    await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
    await changing;
  } finally {
    pending.resolve();
    await saving;
  }
  expect(notifications).toHaveBeenCalledOnce();
  expect(following(first)).toBe(false);
});

test.each([false, true])(
  "a late assignment cannot affect the next session, groups=%s",
  async (groups) => {
    const pending = Promise.withResolvers<{ previous: string; current: string }>();
    const save = vi.fn(() => pending.promise);
    const saving = saveAssignment(
      first,
      save,
      {
        version: "1",
        followers: [{ email, firstNames: null, lastName: null, followsDossier: false }],
        groups: [],
      },
      { version: "1", personneEmails: [email], groups: groups ? ["service"] : undefined },
    );
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    store.capabilities = {};
    pending.resolve({ previous: "old", current: "new" });
    expect(await saving).toBe(false);
    expect(store.followRelations).toBeUndefined();
    expect(reloadAfterAccessChange).not.toHaveBeenCalled();
  },
);
