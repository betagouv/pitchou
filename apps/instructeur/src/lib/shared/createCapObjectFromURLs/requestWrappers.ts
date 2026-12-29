import { json, RequestError, text } from "#lib/shared/http.ts";
import type { PitchouInstructeurCapabilities } from "@pitchou/types/capabilities.ts";

export { RequestError };

const commonRequestInit = { headers: { Accept: "application/json" } };

export function wrapGETUrl(url: string | undefined): any {
  return url ? () => json(url, commonRequestInit) : undefined;
}

export function wrapDossierListUrl<T>(url: string | undefined) {
  if (!url) return undefined;
  return async (dossierId?: number): Promise<T[]> => {
    const target = dossierId === undefined ? url : url + "?dossierId=" + dossierId;
    const rows = await json<T[]>(target, commonRequestInit);
    if (!Array.isArray(rows)) throw new TypeError("Liste de dossiers invalide");
    return rows;
  };
}

export function wrapPOSTUrl(url: string | undefined, extraInit: RequestInit = {}): any {
  if (!url) return undefined;
  return (args: any) =>
    json(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
      ...extraInit,
    });
}

export function wrapDeleteById(url: string | undefined, placeholder: string): any {
  if (!url) return undefined;
  if (!url.includes(placeholder))
    throw new Error(`Cap URL ${url} ne contient pas le placeholder ${placeholder}`);
  return (id: any) =>
    text(url.replace(placeholder, encodeURIComponent(String(id))), { method: "DELETE" });
}

export function wrapDecisionSave(
  url: string | undefined,
): PitchouInstructeurCapabilities["modifierDecisionAdministrativeDansDossier"] | undefined {
  if (!url) return undefined;
  return async (decision) => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(decision),
    });
    if (response.ok) return;

    // Only show validation messages, never a proxy error page or server diagnostics.
    if (response.status === 400 || response.status === 413) {
      const body = await response.json().catch(() => null);
      if (typeof body?.message === "string" && body.message.trim()) {
        throw new RequestError(response.status, body.message);
      }
    }
    throw new RequestError(response.status, `${response.status} ${response.statusText}`.trim());
  };
}

/** The message of a SvelteKit `error()` body, or the raw text. */
function errorMessageFromBody(body: string): string {
  try {
    const parsed = JSON.parse(body);
    if (parsed && typeof parsed.message === "string") return parsed.message;
  } catch {
    // not JSON: fall through to the raw text
  }
  return body.trim();
}

/**
 * JSON POST that surfaces the server's error message instead of the HTTP helper's
 * bare status text, and returns undefined on an empty (204) response.
 */
export function wrapJsonPOST(url: string | undefined, extraInit: RequestInit = {}): any {
  if (!url) return undefined;
  return async (args: unknown) => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(args),
      ...extraInit,
    });
    const body = await response.text().catch(() => "");
    if (!response.ok) {
      throw new RequestError(
        response.status,
        errorMessageFromBody(body) || `Une erreur est survenue (${response.status})`,
      );
    }
    return body ? JSON.parse(body) : undefined;
  };
}
