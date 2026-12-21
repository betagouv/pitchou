import { expect, test, vi } from "vitest";
import { addEvenementForUser } from "@pitchou/server/database/evenements_metriques.ts";
import { POST } from "./+server.ts";

vi.mock("@pitchou/server/database/evenements_metriques.ts", () => ({
  addEvenementForUser: vi.fn(),
}));

test("keeps the query in analytics but out of database error logs", async () => {
  const text = "Projet des Tilleuls";
  const event = { type: "rechercherDesDossiers", details: { filters: { text }, resultCount: 0 } };
  vi.mocked(addEvenementForUser).mockRejectedValueOnce(new Error(`Insert failed: ${text}`));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await POST({
      locals: { user: { id: 12 } },
      request: new Request("https://pitchou.test/api/metriques/evenements", {
        method: "POST",
        body: JSON.stringify(event),
      }),
    } as Parameters<typeof POST>[0]);
    expect(addEvenementForUser).toHaveBeenCalledWith(12, event);
    expect(log.mock.calls).toEqual([["Échec de l’enregistrement de l’évènement.", event.type]]);
  } finally {
    log.mockRestore();
  }
});
