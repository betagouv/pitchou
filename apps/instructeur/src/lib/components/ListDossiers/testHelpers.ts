import { parseDossiersQuery, type DossiersQuery } from "./listModel.ts";
import type { DossierSummary } from "@pitchou/types/API_Pitchou.ts";
import type { PitchouState } from "#lib/state/store.svelte.ts";
import type { DossiersListOptions, DossiersListPage } from "@pitchou/types/dossierList.ts";
import { vi } from "vitest";

export function makeServerPage(overrides: Partial<DossiersListPage> = {}): DossiersListPage {
  return {
    items: [],
    total: 0,
    scopeTotal: 0,
    page: 1,
    pageSize: 10,
    followRelations: [],
    notifications: [],
    ...overrides,
  };
}

const NO_OPTIONS: DossiersListOptions = {
  activites: [],
  assignedDepartments: [],
  instructeurs: [],
  unofficialDepartments: [],
};

/**
 * Stubs the list endpoints for the list pages: `answer` builds each page from its URL params
 * (the requested page by default), `options` feeds the filters, the activity referentiel is empty.
 */
export function stubListRequests(
  answer: (params: URLSearchParams) => Partial<DossiersListPage> = () => ({}),
  options = NO_OPTIONS,
) {
  const fetcher = vi.fn(async (url: string) => {
    const { pathname, searchParams } = new URL(url, "http://localhost");
    if (pathname !== "/dossiers/page")
      return Response.json(
        pathname === "/dossiers/options" ? options : { groupes: [], activites: [] },
      );
    const page = Number(searchParams.get("page") ?? 1);
    const pageSize = Number(searchParams.get("pageSize") ?? 10);
    return Response.json(makeServerPage({ page, pageSize, ...answer(searchParams) }));
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

/** Brands a raw number as a DossierId for the test fixtures */
export const dossierId = (n: number) => n as DossierSummary["id"];

/** A valid query with all defaults, overridable field by field */
export function makeQuery(overrides: Partial<DossiersQuery> = {}): DossiersQuery {
  return { ...parseDossiersQuery(new URLSearchParams()), ...overrides };
}

export function makeDossier(overrides: Partial<DossierSummary> = {}): DossierSummary {
  return {
    id: dossierId(1),
    access: "complet",
    departments: ["75"],
    name: "Dossier test",
    phase: "Instruction",
    depot_date: new Date("2024-01-01"),
    especesImpacteesCD_REF: [],
    ...overrides,
  } as DossierSummary;
}

export type Notification =
  PitchouState["notificationByDossier"] extends Map<infer _K, infer V> ? V : never;

export function makeNotification(overrides: Partial<Notification> = {}): Notification {
  return {
    viewed: true,
    updated_at: null,
    viewed_at: null,
    new_arrival: null,
    new_follow: null,
    changes: [],
    ...overrides,
  };
}
