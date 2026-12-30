import { expect, test } from "vitest";
import { getFirstLoginDate } from "@pitchou/server/database/aarri/firstLogin.ts";
import { db } from "../setup/db.ts";

async function createUser(email: string) {
  const [user] = await db("auth_user").insert({ email }).returning("*");
  return user;
}

test("returns the earliest login event of the user, ignoring other events and users", async () => {
  const user = await createUser("camille@dept.gouv.fr");
  const other = await createUser("autre@dept.gouv.fr");
  await db("evenement_metrique").insert([
    { personne: user.id, evenement: "seConnecter", date: "2026-03-10T09:00:00.000Z" },
    { personne: user.id, evenement: "seConnecter", date: "2026-02-04T09:00:00.000Z" },
    { personne: user.id, evenement: "modifierPrescription", date: "2026-01-05T09:00:00.000Z" },
    { personne: other.id, evenement: "seConnecter", date: "2025-12-01T09:00:00.000Z" },
  ]);

  expect(await getFirstLoginDate(user.id, db)).toEqual(new Date("2026-02-04T09:00:00.000Z"));
});

test("returns null when the user never logged in", async () => {
  const user = await createUser("jamais@dept.gouv.fr");
  await db("evenement_metrique").insert({ personne: user.id, evenement: "modifierPrescription" });

  expect(await getFirstLoginDate(user.id, db)).toBeNull();
});
