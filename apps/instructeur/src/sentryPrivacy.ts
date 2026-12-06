import { createSentryPrivacy } from "@pitchou/common/sentryPrivacy.ts";

// Vite expands Object.keys(import.meta.glob(...)) to filenames without importing the routes.
const routeFiles = Object.keys(import.meta.glob("./routes/**/+{page.svelte,server.ts}"));
export const sentryPrivacy = createSentryPrivacy(routeFiles);
