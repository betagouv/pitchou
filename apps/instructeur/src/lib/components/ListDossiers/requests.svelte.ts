import type {
  DossiersListOptions,
  DossiersListPage,
  DossiersListScope,
} from "@pitchou/types/dossierList.ts";
import { loadDossiersOptions, loadDossiersPage } from "./transport.ts";
import { RequestError } from "#lib/shared/http.ts";
import { store } from "#lib/state/store.svelte.ts";
import type { LoadError } from "./props.ts";

type ShownPage = { query: string; result: DossiersListPage; options: DossiersListOptions };

/**
 * The last page each list showed. A list mounting again on the same query, such as on coming
 * back from a dossier, shows it at once while it reloads, so the browser can restore the scroll.
 */
const lastPages = new Map<DossiersListScope, ShownPage>();

export const forgetLastDossiersPages = () => lastPages.clear();

function loadError(status: number | undefined): LoadError {
  if (status === 401 || status === 403)
    return {
      kind: "sessionExpired",
      message:
        "Votre lien de connexion n’est plus valide. Reconnectez-vous pour charger vos dossiers.",
    };
  // The server rejects impossible dates and too many values of a filter: retrying cannot help.
  if (status === 400)
    return {
      kind: "invalidQuery",
      message: "Le lien de cette page contient des filtres non valides.",
    };
  return { kind: "failed", message: "Le chargement des dossiers a échoué. Veuillez réessayer." };
}

export function createServerDossiers(initial: { scope: DossiersListScope; query: string }) {
  const last = lastPages.get(initial.scope);
  const shown = last?.query === initial.query ? last : undefined;
  let result = $state<DossiersListPage | undefined>(shown?.result);
  let options = $state<DossiersListOptions | undefined>(shown?.options);
  let busy = $state(true);
  // Kept while the next request runs, so a retry leaves its alert, and its focus, in place.
  let error = $state<LoadError>();
  let controller: AbortController | undefined;
  let version = 0;
  // Shown options are reloaded with the page, as they may have changed since.
  let optionsScope: DossiersListScope | undefined;

  function cancel() {
    version++;
    controller?.abort();
  }

  async function load(scope: DossiersListScope, query: string, refreshOptions = false) {
    cancel();
    const requestVersion = version;
    controller = new AbortController();
    busy = true;
    try {
      const [next, nextOptions] = await Promise.all([
        loadDossiersPage(scope, query, controller.signal),
        !options || optionsScope !== scope || refreshOptions
          ? loadDossiersOptions(scope, controller.signal)
          : options,
      ]);
      if (version !== requestVersion) return;
      options = nextOptions;
      optionsScope = scope;
      result = next;
      error = undefined;
      lastPages.set(scope, { query, result: next, options: nextOptions });
      return next;
    } catch (cause) {
      if (version !== requestVersion) return;
      controller.abort();
      error = loadError(cause instanceof RequestError ? cause.status : undefined);
      if (error.kind === "sessionExpired") {
        // A denied refresh invalidates both lists, including pages saved for back navigation.
        forgetLastDossiersPages();
        result = undefined;
        options = undefined;
        store.dossierSummaries.clear();
        store.followRelations?.clear();
        store.notificationByDossier.clear();
      }
    } finally {
      if (version === requestVersion) busy = false;
    }
  }

  return {
    load,
    cancel,
    get result() {
      return result;
    },
    get options() {
      return options;
    },
    get busy() {
      return busy;
    },
    get error() {
      return error;
    },
  };
}
