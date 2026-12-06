import { expect, test } from "vitest";
import { createPageViewTracker } from "./tracking.ts";

function destination(path: string, id: string | null) {
  return { url: new URL(path, "https://pitchou.test"), route: { id } };
}

test("excludes nested return URLs, query strings, fragments and the browser referrer", () => {
  const track = createPageViewTracker();
  const queue: unknown[][] = [];
  const login = destination(
    "/auth/login?redirectTo=%2Fdossier%2F123%3Fsecret%3Dprivate&referrer=%2Fdossier%2F123#code",
    "/auth/login",
  );
  track(queue, { type: "enter", to: login, from: null }, "/auth/login");

  expect(queue).toEqual([
    ["setReferrerUrl", ""],
    ["setCustomUrl", "https://pitchou.test/auth/login"],
    ["setDocumentTitle", "/auth/login"],
    ["trackPageView"],
  ]);
});

test("uses the not-found label for an unknown hydrated page", () => {
  const queue: unknown[][] = [];
  const to = destination("/unknown/maybe-private", null);
  createPageViewTracker()(queue, { type: "enter", to, from: null }, null);

  expect(queue).toEqual([
    ["setReferrerUrl", ""],
    ["setCustomUrl", "https://pitchou.test/page-introuvable"],
    ["setDocumentTitle", "/page-introuvable"],
    ["trackPageView"],
  ]);
});

test("counts public pages once when a navigation strips the secret", () => {
  const track = createPageViewTracker();
  const queue: unknown[][] = [];
  const original = destination("/saisie-especes?secret=private&tab=synthetic", null);
  const cleaned = destination("/saisie-especes?tab=synthetic", "/saisie-especes");
  track(queue, { type: "enter", to: original, from: null }, "/saisie-especes");
  track(queue, { type: "goto", to: cleaned, from: original }, "/saisie-especes");

  expect(queue).toEqual([
    ["setReferrerUrl", ""],
    ["setCustomUrl", "https://pitchou.test/saisie-especes"],
    ["setDocumentTitle", "/saisie-especes"],
    ["trackPageView"],
  ]);
});

test("uses the hydrated route template for the first view and the next SPA referrer", () => {
  const track = createPageViewTracker();
  const processed: unknown[][] = [];
  const tracker = { push: (...commands: unknown[][]) => processed.push(...commands) };
  const first = destination("/dossier/123", null);
  const second = destination("/dossier/456#projet", "/dossier/[dossierId]");
  const unknown = destination("/unknown/maybe-private", null);
  track(tracker, { type: "enter", to: first, from: { url: null } }, "/dossier/[dossierId]");
  track(tracker, { type: "link", to: second, from: first }, "/dossier/[dossierId]");
  track(tracker, { type: "link", to: unknown, from: second }, null);

  expect(processed).toEqual([
    ["setReferrerUrl", ""],
    ["setCustomUrl", "https://pitchou.test/dossier/[dossierId]"],
    ["setDocumentTitle", "/dossier/[dossierId]"],
    ["trackPageView"],
    ["setReferrerUrl", "https://pitchou.test/dossier/[dossierId]"],
    ["setCustomUrl", "https://pitchou.test/dossier/[dossierId]"],
    ["setDocumentTitle", "/dossier/[dossierId]"],
    ["trackPageView"],
    ["setReferrerUrl", "https://pitchou.test/dossier/[dossierId]"],
    ["setCustomUrl", "https://pitchou.test/page-introuvable"],
    ["setDocumentTitle", "/page-introuvable"],
    ["trackPageView"],
  ]);
});
