import { afterEach, expect, test, vi } from "vitest";
import { wrapDecisionSave } from "./requestWrappers.ts";

const save = wrapDecisionSave("/decision-administrative")!;

afterEach(() => vi.unstubAllGlobals());

test("shows the upload size error when saving a decision", async () => {
  const message = "Le fichier arrete.pdf est trop volumineux.";
  vi.stubGlobal("fetch", async () => Response.json({ message }, { status: 413 }));

  await expect(save({})).rejects.toMatchObject({ status: 413, message });
});

test.each([
  [400, "Bad Request", "<html>Proxy error</html>"],
  [500, "Internal Server Error", JSON.stringify({ message: "Internal details" })],
] as const)(
  "keeps the HTTP fallback for a %i without a validation message",
  async (status, statusText, body) => {
    vi.stubGlobal("fetch", async () => new Response(body, { status, statusText }));

    await expect(save({})).rejects.toMatchObject({ status, message: `${status} ${statusText}` });
  },
);
