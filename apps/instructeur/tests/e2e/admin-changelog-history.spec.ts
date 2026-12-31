import { test, expect } from "../fixtures/playwright.ts";
import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { E2E_ADMIN_BASE_URL } from "../setup/e2e-global.ts";

test("jumping between changelog entries in history keeps each edit on its own entry", async ({
  page,
  db,
  loginAs,
}) => {
  const admin = await createInstructeurWithCapToGroup(db);
  await db("auth_permission_bundle").insert({ user_id: admin.id, bundle: "administrateur" });
  const [first, second] = await db("changelog")
    .insert([
      { titre: "Première note", updated_by: admin.email },
      { titre: "Deuxième note", updated_by: admin.email },
    ])
    .returning("id");
  await loginAs(admin.codeAcces);
  const title = page.getByLabel("Titre", { exact: true });
  const list = E2E_ADMIN_BASE_URL + "/changelog";
  await page.goto(list);
  await page.getByRole("link", { name: /Première note/u }).click();
  await expect(title).toHaveValue("Première note");
  await page.getByRole("link", { name: "Retour", exact: true }).click();
  await page.getByRole("link", { name: /Deuxième note/u }).click();
  await expect(title).toHaveValue("Deuxième note");

  // Choosing an older history item skips the list between the two editors.
  await title.fill("Deuxième note modifiée");
  await page.evaluate(() => history.go(-2));
  await expect(page).toHaveURL(list + "/" + first.id);
  await expect(title).toHaveValue("Première note");
  await title.fill("Première note modifiée");
  await page.evaluate(() => history.go(2));
  await expect(page).toHaveURL(list + "/" + second.id);
  await expect(title).toHaveValue("Deuxième note modifiée");
  expect(await db("changelog").orderBy("id").pluck("titre")).toEqual([
    "Première note modifiée",
    "Deuxième note modifiée",
  ]);
});
