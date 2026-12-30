import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "@testing-library/svelte";
import type { User } from "../model.ts";
import UserAccountFields from "./UserAccountFields.svelte";

const current = {
  id: 42,
  email: "camille@example.fr",
  first_names: "Camille",
  last_name: "Martin",
  groupes: [],
} as unknown as User;

function renderFields(user: User | undefined, firstLoginDate: Date | null) {
  render(UserAccountFields, {
    current: user,
    firstLoginDate,
    formId: "user",
    email: user?.email ?? "",
    active: true,
    bundles: [],
  });
}

afterEach(cleanup);

test("shows the first login day in French time", async () => {
  // 23:30 UTC is already the next day in Paris.
  renderFields(current, new Date("2026-02-03T23:30:00.000Z"));
  await expect
    .element(page.getByText("Première connexion enregistrée", { exact: true }))
    .toBeVisible();
  await expect.element(page.getByText("04/02/2026", { exact: true })).toBeVisible();
  await expect
    .element(page.getByText(/évènements enregistrés des 50\s+dernières semaines/u))
    .toBeVisible();
});

test("says when no login was recorded", async () => {
  renderFields(current, null);
  await expect
    .element(page.getByText("Aucune connexion enregistrée", { exact: true }))
    .toBeVisible();
});

test("hides the first login while preparing a new account", async () => {
  renderFields(undefined, null);
  await expect.element(page.getByLabelText("Adresse e-mail professionnelle")).toBeVisible();
  expect(page.getByText("Première connexion enregistrée", { exact: true }).elements()).toHaveLength(
    0,
  );
});
