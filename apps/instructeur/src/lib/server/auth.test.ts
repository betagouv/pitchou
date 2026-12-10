import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { UserId } from "@pitchou/types/permissions.ts";
import { expect, test, vi } from "vitest";
import { readInternalDossierData } from "./auth.ts";

const mocks = vi.hoisted(() => ({ access: vi.fn(), transaction: vi.fn() }));
vi.mock("@pitchou/server/database/dossier.ts", () => ({ dossiersAccessibleToUser: mocks.access }));
vi.mock("@pitchou/server/database.ts", () => ({
  directDatabaseConnection: { transaction: mocks.transaction },
}));

test("internal data and the permission to read it use the same snapshot", async () => {
  const snapshot = {};
  const dossierId = 1 as DossierId;
  const userId = 2 as UserId;
  mocks.transaction.mockImplementation((run) => run(snapshot));
  mocks.access.mockResolvedValue(new Map([[dossierId, "lecture_complete"]]));
  const read = vi.fn().mockResolvedValue(["commentaire"]);
  await expect(readInternalDossierData(dossierId, userId, read)).resolves.toEqual(["commentaire"]);
  expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), {
    isolationLevel: "repeatable read",
    readOnly: true,
  });
  expect(mocks.access).toHaveBeenCalledWith(dossierId, userId, snapshot);
  expect(read).toHaveBeenCalledWith(dossierId, snapshot);

  mocks.access.mockResolvedValue(new Map([[dossierId, "lecture"]]));
  await expect(readInternalDossierData(dossierId, userId, read)).rejects.toMatchObject({
    status: 403,
  });
  expect(read).toHaveBeenCalledOnce();
});
