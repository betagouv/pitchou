import { cleanup, render, screen } from "@testing-library/svelte";
import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import type { GroupeInstructeursId } from "@pitchou/types/database/public/GroupeInstructeurs.ts";
import GroupAssignmentFields from "./GroupAssignmentFields.svelte";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderFields(dossierCount?: number) {
  render(GroupAssignmentFields, {
    data: { activites: [], users: [] },
    formId: "editor",
    current:
      dossierCount === undefined
        ? undefined
        : { id: "group-id" as GroupeInstructeursId, dossierCount },
    name: "Groupe de test",
    active: true,
    rules: [],
    members: [],
  });
}

test("new groups have no dossiers tab", () => {
  renderFields();
  expect(screen.queryByRole("tab", { name: /Dossiers/u })).toBeNull();
});

test("dossiers load on demand, retry the failed page and preserve the group draft", async () => {
  const fetchPage = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        dossiers: [{ id: 8, name: "Inventaire", accessLevel: "read" }],
        page: 1,
        total: 2,
        pageCount: 2,
        pageSize: 1,
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 500 }))
    .mockResolvedValueOnce(
      Response.json({
        dossiers: [{ id: 7, name: null, accessLevel: "instruct" }],
        page: 2,
        total: 2,
        pageCount: 2,
        pageSize: 1,
      }),
    );
  vi.stubGlobal("fetch", fetchPage);
  renderFields(2);
  const name = page.getByLabelText("Nom du groupe");
  await name.fill("Modification");
  expect(fetchPage).not.toHaveBeenCalled();
  await page.getByRole("tab", { name: "Dossiers 2" }).click();
  const link = page.getByRole("link", { name: /Inventaire/u });
  await expect.element(link).toHaveAttribute("href", "/dossiers/8");
  await expect.element(link).toHaveAttribute("target", "_blank");
  await expect.element(page.getByText("Lecture complète")).toBeVisible();
  await page.getByRole("button", { name: "Page suivante" }).click();
  await page.getByRole("button", { name: "Réessayer" }).click();
  await expect
    .element(page.getByRole("link", { name: /Dossier sans nom/u }))
    .toHaveAttribute("href", "/dossiers/7");
  await expect.element(page.getByText("Instruction", { exact: true })).toBeVisible();
  expect(fetchPage.mock.calls.map(([url]) => url)).toEqual(
    [1, 2, 2].map((number) => `/api/groupes-instructeurs/group-id/dossiers?page=${number}`),
  );
  await page.getByRole("tab", { name: "Groupe", exact: true }).click();
  await expect.element(name).toHaveValue("Modification");
});

test.each([0, 1])("retrying the initial load focuses the result for %i dossiers", async (total) => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({
          dossiers: total ? [{ id: 8, name: "Inventaire", accessLevel: "read" }] : [],
          page: 1,
          total,
          pageCount: 1,
          pageSize: 10,
        }),
      ),
  );
  renderFields(total);
  await page.getByRole("tab", { name: /Dossiers/u }).click();
  await page.getByRole("button", { name: "Réessayer" }).click();
  const summary = total ? "Dossiers 1 à 1 sur 1" : "Aucun dossier n’est affecté à ce groupe.";
  await expect.element(page.getByText(summary)).toHaveFocus();
});

test("empty groups show a zero count and no pagination", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json({
        dossiers: [],
        page: 1,
        total: 0,
        pageCount: 1,
        pageSize: 10,
      }),
    ),
  );
  renderFields(0);
  await page.getByRole("tab", { name: "Dossiers 0" }).click();
  await expect.element(page.getByText("Aucun dossier n’est affecté à ce groupe.")).toBeVisible();
  expect(screen.queryByRole("navigation")).toBeNull();
});

test("loading uses hidden placeholder rows sized to each page and announces progress", async () => {
  const first = Promise.withResolvers<Response>();
  const last = Promise.withResolvers<Response>();
  vi.stubGlobal(
    "fetch",
    vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(last.promise),
  );
  renderFields(13);
  await page.getByRole("tab", { name: "Dossiers 13" }).click();
  const panel = screen.getByRole("tabpanel");
  expect(screen.getByRole("status").classList.contains("sr-only")).toBe(true);
  expect(panel.querySelectorAll('[aria-hidden="true"] li')).toHaveLength(10);
  expect(screen.queryByRole("list")).toBeNull();

  first.resolve(
    Response.json({
      dossiers: Array.from({ length: 10 }, (_, id) => ({
        id,
        name: "Projet",
        accessLevel: "read",
      })),
      page: 1,
      total: 13,
      pageSize: 10,
      pageCount: 2,
    }),
  );
  await page.getByRole("button", { name: "Page suivante" }).click();
  expect(panel.querySelectorAll('[aria-hidden="true"] li')).toHaveLength(3);
  expect(screen.queryByRole("link")).toBeNull();
  last.resolve(
    Response.json({
      dossiers: [{ id: 11, name: "Dernier projet", accessLevel: "read" }],
      page: 2,
      total: 11,
      pageSize: 10,
      pageCount: 2,
    }),
  );
  await expect.element(page.getByRole("link", { name: /Dernier projet/u })).toBeVisible();
  expect(screen.queryByRole("status")).toBeNull();
  expect(panel.querySelectorAll('[aria-hidden="true"] li')).toHaveLength(0);
});
