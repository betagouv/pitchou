import { json } from "#lib/shared/http.ts";
import { removeStorage } from "#lib/shared/storage.ts";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import { store } from "#lib/state/store.svelte.ts";
import { SCHEMA_DS_88444 } from "#lib/shared/dataPaths.ts";

import createCapObjectFromURLs from "#lib/shared/createCapObjectFromURLs.ts";
import { sendEvenement } from "#lib/shared/aarri.ts";
import { readCommentDraft, reloadAfterAccessChange } from "#lib/dossier/commentDraft.ts";
import { refreshNotifications } from "#lib/dossier/notification.ts";

import type {
  AssignmentAuthorization,
  PitchouInstructeurCapabilities,
  IdentiteInstructeurPitchou,
} from "@pitchou/types/capabilities.ts";
import type { StringValues } from "@pitchou/types/tools.d.ts";

export const PITCHOU_SECRET_STORAGE_KEY = "secret-pitchou";

export function loadRelationSuivi() {
  if (store.capabilities?.listFollowRelations) {
    return store.capabilities.listFollowRelations().then((followRelationsDB) => {
      if (!followRelationsDB || !Array.isArray(followRelationsDB)) {
        throw new TypeError("On attendait un tableau de relation suivis ici !");
      }

      const followRelations: NonNullable<typeof store.followRelations> = new SvelteMap();

      for (const { personneEmail, followedDossierIds } of followRelationsDB) {
        followRelations.set(personneEmail!, new SvelteSet(followedDossierIds));
      }

      store.followRelations = followRelations;
    });
  }
}

export function loadRecentSearches() {
  return store.capabilities?.listRecentSearches?.().then((recentSearches) => {
    if (!Array.isArray(recentSearches)) {
      throw new TypeError("On attendait un tableau de recherches récentes ici !");
    }

    store.recentSearches = recentSearches;
  });
}

export function loadNotificationByDossierForCurrentInstructeur() {
  return refreshNotifications();
}

export function loadSchemaDS88444() {
  return json<NonNullable<typeof store.schemaDS88444>>(SCHEMA_DS_88444).then((schema) => {
    store.schemaDS88444 = schema;
    return schema;
  });
}

export function loadSynchronizationResults() {
  return json<{ success: boolean; timestamp: string }[]>("/resultats-synchronisation").then(
    (synchronizationResults) => {
      if (!synchronizationResults) throw new Error("Résultats de synchronisation absents");
      store.demarcheNumerique88444SynchronizationResults = synchronizationResults.map(
        ({ success, timestamp }) => ({ success, timestamp: new Date(timestamp) }),
      );
    },
  );
}

export function clearSessionOnLogoutNavigation() {
  // The account form must stay mounted until the browser has submitted it.
  window.addEventListener("pagehide", clearLocalSession, { once: true });
}

function clearLocalSession() {
  store.capabilities = {};
  store.identité = undefined;

  store.dossierSummaries = new SvelteMap();
  store.fullDossiers = new SvelteMap();
  store.readOnlyDossiers = new SvelteMap();
  store.followRelations = new SvelteMap();
  store.notificationByDossier = new SvelteMap();
  store.recentSearches = undefined;

  void removeStorage(PITCHOU_SECRET_STORAGE_KEY).catch(() => undefined);
}

let authorizationVersion: string | undefined;

let pendingAssignment: Promise<unknown> | undefined;

// Only accept the authorization change made by this tab and only while the
// actor can still instruct this dossier. Reload for any other change.
export async function applyGroupAssignment(request: Promise<AssignmentAuthorization | undefined>) {
  pendingAssignment = request;
  try {
    const change = await request;
    if (!change?.current || change.previous !== authorizationVersion) {
      if (change?.current) reloadAfterAccessChange();
      else window.location.reload();
      return false;
    }
    authorizationVersion = change.current;
    return true;
  } finally {
    pendingAssignment = undefined;
  }
}

async function refreshAuthorization(): Promise<void> {
  if (document.visibilityState !== "visible") return;
  try {
    // A focus event can arrive between commit and the assignment response.
    if (pendingAssignment) await pendingAssignment.catch(() => {});
    const version = authorizationVersion;
    const response = await fetch("/api/session");
    const current = response.ok ? await response.json() : null;
    if (pendingAssignment || version !== authorizationVersion) return refreshAuthorization();
    if (response.status === 401 && store.identité) window.location.reload();
    else if (current && current.authorizationVersion !== authorizationVersion) {
      if (current.identité?.email === store.identité?.email) reloadAfterAccessChange();
      else window.location.reload();
    }
  } catch {
    /* A disconnected browser will retry on the next focus. */
  }
}

type CapsResponse = StringValues<PitchouInstructeurCapabilities> & {
  identité: IdentiteInstructeurPitchou;
  authorizationVersion: string;
  maxUploadSizeBytes?: number;
};

function initCapabilities() {
  return fetch("/api/session")
    .then(async (response) =>
      response.status === 401
        ? null
        : response.ok
          ? response.json()
          : Promise.reject(new Error("Impossible de charger votre compte")),
    )
    .then((response) => {
      if (response && typeof response === "object") {
        const capsURLs = response as CapsResponse;
        authorizationVersion = capsURLs.authorizationVersion;
        store.capabilities = createCapObjectFromURLs(capsURLs);

        if (capsURLs.identité) {
          store.identité = capsURLs.identité;
        }

        if (typeof capsURLs.maxUploadSizeBytes === "number") {
          store.maxUploadSizeBytes = capsURLs.maxUploadSizeBytes;
        }

        sendEvenement({ type: "seConnecter" });
      }
    });
}

export function init() {
  readCommentDraft();
  window.addEventListener("focus", refreshAuthorization);
  return Promise.all([
    removeStorage(PITCHOU_SECRET_STORAGE_KEY).then(() => initCapabilities()),
    loadSchemaDS88444(),
    loadSynchronizationResults(),
  ]);
}
