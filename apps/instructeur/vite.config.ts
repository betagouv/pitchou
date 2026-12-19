import adapter from "@sveltejs/adapter-node";
import { getRequest } from "@sveltejs/kit/node";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { sveltekit } from "@sveltejs/kit/vite";
import { sentrySvelteKit } from "@sentry/sveltekit";
import tailwindcss from "@tailwindcss/vite";
import { fleetNotifications } from "./preview/notificationPlugin.ts";
import { resolveAppOrigin } from "@pitchou/server/requestOrigin.ts";

export default defineConfig(({ command, isPreview, mode }) => {
  const backendTest = mode === "backend-test";
  if (!backendTest) {
    // The app runs from its workspace, while the .env lives at the repo root.
    try {
      process.loadEnvFile?.("../../.env");
    } catch {}
  }

  const devOrigin =
    command === "serve" && !isPreview
      ? process.env.PUBLIC_SITE_URL_PITCHOU || undefined
      : undefined;
  const origin =
    resolveAppOrigin("instructeur", process.env) ??
    (devOrigin ? new URL(devOrigin).origin : undefined);
  const nodeAdapter = adapter();
  if (origin) {
    // Vite receives HTTP from the local TLS proxy. Keep Request and event.url on the public origin.
    nodeAdapter.vite = {
      ...nodeAdapter.vite,
      getRequest: (options) => getRequest({ ...options, base: origin }),
    };
  }

  return {
    envDir: backendTest ? false : undefined,
    define: { __PITCHOU_ORIGIN__: JSON.stringify(origin ?? null) },
    plugins: [
      fleetNotifications(),
      !backendTest &&
        sentrySvelteKit({
          org: process.env.SENTRY_ORG,
          project: process.env.SENTRY_PROJECT_INSTRUCTEUR,
          authToken: process.env.SENTRY_AUTH_TOKEN,
          adapter: "node",
        }),
      tailwindcss(),
      sveltekit({
        adapter: nodeAdapter,
        paths: { origin },
        // SvelteKit loads its own env files independently of Vite's envDir.
        env: backendTest ? { dir: "tests" } : undefined,
        preprocess: vitePreprocess(),
        tracing: { server: !backendTest },
      }),
    ],
    server: {
      host: "127.0.0.1",
      allowedHosts: origin ? [new URL(origin).hostname] : [],
      port: 5173,
      strictPort: true,
    },
    optimizeDeps: {
      // MapLibre v6's worker entry is lost when Vite pre-bundles the package.
      exclude: ["maplibre-gl"],
    },
    ssr: {
      external: ["knex", "pg", "@aws-sdk/client-s3"],
    },
  };
});
