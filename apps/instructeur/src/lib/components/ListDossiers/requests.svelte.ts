import type {
  DossiersListOptions,
  DossiersListPage,
  DossiersListScope,
} from "@pitchou/types/dossierList.ts";
import { loadDossiersOptions, loadDossiersPage } from "./transport.ts";
import { RequestError } from "#lib/shared/http.ts";
import type { LoadError } from "./props.ts";

type ShownPage = { query: string; result: DossiersListPage; options: DossiersListOptions };

/**
 * The last page each list showed. A list mounting again on the same query, such as on coming
 * back from a dossier, shows it at once while it reloads, so the browser can restore the scroll.
 */
const lastPages = new Map<DossiersListScope, ShownPage>();

export const forgetLastDossiersPages = () => lastPages.clear();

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
      const sessionExpired =
        cause instanceof RequestError && (cause.status === 401 || cause.status === 403);
      error = {
        sessionExpired,
        message: sessionExpired
          ? "Votre lien de connexion n’est plus valide. Reconnectez-vous pour charger vos dossiers."
          : "Le chargement des dossiers a échoué. Veuillez réessayer.",
      };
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
