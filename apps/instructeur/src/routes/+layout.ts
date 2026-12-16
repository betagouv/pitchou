import { browser } from "$app/env";
import { init } from "#lib/shared/main.ts";
import type { LayoutLoad } from "./$types.js";

export const ssr = false;
export const prerender = false;
export const trailingSlash = "never";

export const load: LayoutLoad = async ({ route }) => {
  if (browser) {
    const initialised = init();
    // The standalone form has no account, schema or synchronization dependencies.
    // Tracking route.id makes subsequent authenticated navigation wait for initialization.
    if (route.id === "/saisie-especes") {
      void initialised.catch((error) => console.warn("Application initialization failed", error));
    } else {
      await initialised;
    }
  }
  return {};
};
