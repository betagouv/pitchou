import { expect, test } from "vitest";
import { createInstructeurWithDossier } from "../factories/index.ts";
import { fetchAuthenticated } from "../helpers/auth.ts";
import { db } from "../setup/db.ts";
import { ADMIN_BASE_URL, INTEGRATION_BASE_URL } from "../setup/integration-global.ts";

test.each([ADMIN_BASE_URL, INTEGRATION_BASE_URL])(
  "the sign-in page and its login redirect specify no storage at %s",
  async (baseUrl) => {
    const login = await fetch(`${baseUrl}/auth/login`);
    expect(login.status).toBe(200);
    expect(login.headers.get("cache-control")).toBe("private, no-store");

    const redirect = await fetch(`${baseUrl}/dossiers`, {
      redirect: "manual",
      headers: { accept: "text/html" },
    });
    expect(redirect.status).toBe(baseUrl === ADMIN_BASE_URL ? 302 : 303);
    expect(redirect.headers.get("location")).toContain("/auth/login");
    expect(redirect.headers.get("cache-control")).toBe("private, no-store");
  },
);

test("public changelog responses that refresh a session specify no storage", async () => {
  const url = `${INTEGRATION_BASE_URL}/api/changelog`;
  const anonymous = await fetch(url);
  expect(anonymous.status).toBe(200);
  expect(anonymous.headers.get("cache-control")).toBe("no-cache");

  const instructor = await createInstructeurWithDossier(db);
  const signedIn = await fetchAuthenticated(instructor.cap, url);
  expect(signedIn.status).toBe(200);
  expect(signedIn.headers.get("cache-control")).toBe("private, no-store");
  expect(signedIn.headers.getSetCookie()).toEqual(
    expect.arrayContaining([expect.stringContaining("pitchou_session=")]),
  );
});
