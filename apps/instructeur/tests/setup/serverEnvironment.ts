import { TEST_EMAIL_ENVIRONMENT } from "./emailEnvironment.ts";

/** Both test suites run production builds with local services and synthetic credentials. */
export function testServerEnvironment(parent: NodeJS.ProcessEnv) {
  return {
    ...parent,
    NODE_ENV: "production",
    ...TEST_EMAIL_ENVIRONMENT,
    DEMARCHE_SIMPLIFIEE_API_TOKEN: "test",
    KEY_CHIFFREMENT_DONNEES_INSTRUCTIONS_DOSSIER: "testtesttesttesttesttesttesttesttesttest",
    PUBLIC_MATOMO_SITE_ID: "",
    PUBLIC_SENTRY_DSN_ADMIN: "",
    PUBLIC_SENTRY_DSN_INSTRUCTEUR: "",
    SENTRY_DSN: "",
  };
}
