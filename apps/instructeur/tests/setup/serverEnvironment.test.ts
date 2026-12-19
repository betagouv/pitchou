import { expect, test } from "vitest";
import { testServerEnvironment } from "./serverEnvironment.ts";

test("test servers discard inherited telemetry destinations and dossier keys", () => {
  const environment = testServerEnvironment({
    PUBLIC_MATOMO_SITE_ID: "123",
    PUBLIC_SENTRY_DSN_ADMIN: "https://admin.example.invalid",
    PUBLIC_SENTRY_DSN_INSTRUCTEUR: "https://instructeur.example.invalid",
    SENTRY_DSN: "https://fallback.example.invalid",
    KEY_CHIFFREMENT_DONNEES_INSTRUCTIONS_DOSSIER: "inherited-key",
  });

  expect(environment).toMatchObject({
    PUBLIC_MATOMO_SITE_ID: "",
    PUBLIC_SENTRY_DSN_ADMIN: "",
    PUBLIC_SENTRY_DSN_INSTRUCTEUR: "",
    SENTRY_DSN: "",
    KEY_CHIFFREMENT_DONNEES_INSTRUCTIONS_DOSSIER: "testtesttesttesttesttesttesttesttesttest",
  });
});
