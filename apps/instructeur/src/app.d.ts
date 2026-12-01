import type { SessionUser } from "@pitchou/types/permissions.ts";
import type { ExternalApiPrincipal } from "@pitchou/server/database/externalApi.ts";
import type { ExternalApiRequestQuery } from "@pitchou/server/database/externalApi/requests.ts";
declare global {
  const __PITCHOU_ORIGIN__: string | null;
  interface Window {
    dsfr(element: HTMLElement): { modal: { conceal(): void } };
  }
  namespace App {
    interface Locals {
      user: SessionUser | null;
      externalApi?: ExternalApiPrincipal;
      externalApiQuery?: ExternalApiRequestQuery;
    }
  }
}
export {};
