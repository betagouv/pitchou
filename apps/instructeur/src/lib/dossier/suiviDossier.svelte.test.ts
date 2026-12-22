import { afterEach, expect, test, vi } from "vitest";
import { store } from "#lib/state/store.svelte.ts";
import {
  loadRelationSuivi,
  instructeurFollowsDossier,
  instructeurLeavesDossier,
  queueDossierFollowUpdate,
} from "./suiviDossier.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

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
