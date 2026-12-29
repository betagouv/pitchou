import "@gouvfr/dsfr/dist/dsfr.min.css";
import "../../app.css";
import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "@testing-library/svelte";
import { page as appPage } from "$app/state";
import type { UtilisateurAARRI } from "@pitchou/types/API_Pitchou.ts";
import type { Permission } from "@pitchou/types/permissions.ts";
import UtilisateurCards from "./UtilisateurCards.svelte";

vi.mock("$app/state", () => ({ page: { data: {} } }));

function signInWith(permissions: Permission[]) {
  appPage.data = { user: { email: "admin@example.fr", permissions } };
}

const email = "alexandre.dupont@developpement-durable.gouv.fr";
const utilisateur: UtilisateurAARRI = {
  personneId: 42,
  email,
  firstNames: null,
  lastName: null,
  niveau: "retenu",
  groupesInstructeurs: ["DREAL Nouvelle-Aquitaine"],
  actionCount: 42,
  lastActivityDate: null,
};

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await page.viewport(1280, 720);
});

test.each([320, 430])("clipboard rejection keeps long emails readable at %i px", async (width) => {
  await page.viewport(width, 844);
  signInWith(["admin:access", "users:manage"]);
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("Clipboard denied"));
  const { container } = render(UtilisateurCards, {
    utilisateurs: [utilisateur],
  });
  container.className = "admin-ui p-2";
  const address = page.getByText(email, { exact: true });
  const initialWidth = address.element().getBoundingClientRect().width;
  await page.getByRole("button", { name: `Copier l'adresse e-mail ${email}`, exact: true }).click();
  const error = page.getByText("Copie impossible", { exact: true });
  await expect.element(error).toBeVisible();
  const bounds = address.element().getBoundingClientRect();
  expect(bounds.width).toBeCloseTo(initialWidth, 0);
  expect(error.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(bounds.bottom);
  expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
});

test("a button opens the user page for accounts allowed to manage users", async () => {
  signInWith(["admin:access", "users:manage"]);
  render(UtilisateurCards, { utilisateurs: [utilisateur] });
  await expect
    .element(page.getByRole("link", { name: `Afficher la fiche de ${email}`, exact: true }))
    .toHaveAttribute("href", "/utilisateurs/42");
});

test("the user page button is hidden for accounts not allowed to manage users", async () => {
  signInWith(["admin:access"]);
  render(UtilisateurCards, { utilisateurs: [utilisateur] });
  await expect.element(page.getByText(email, { exact: true })).toBeVisible();
  expect(page.getByRole("link").elements()).toHaveLength(0);
});

test.each([
  { firstNames: "Camille", lastName: "Martin", name: "Camille Martin" },
  { firstNames: null, lastName: null, name: "l'utilisateur sans adresse e-mail" },
])("the user page button names accounts without an email: $name", async ({ name, ...identite }) => {
  signInWith(["admin:access", "users:manage"]);
  render(UtilisateurCards, { utilisateurs: [{ ...utilisateur, ...identite, email: null }] });
  const button = page.getByRole("link", { name: `Afficher la fiche de ${name}`, exact: true });
  await expect.element(button).toHaveAttribute("href", "/utilisateurs/42");
  await expect.element(button).toHaveAttribute("title", `Afficher la fiche de ${name}`);
});
