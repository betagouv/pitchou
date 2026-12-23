import { beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const insert = vi.fn().mockResolvedValue(undefined);
  const first = vi.fn().mockResolvedValue(undefined);
  const query = {
    insert: (...args: unknown[]) => {
      const operation = insert(...args);
      return Object.assign(operation, {
        returning: () => operation.then(() => [{ id: "recorded-action" }]),
      });
    },
    first,
    where: vi.fn().mockReturnThis(),
    forUpdate: vi.fn().mockReturnThis(),
  };
  const transaction = Object.assign(
    vi.fn(() => query),
    { isTransaction: true, raw: vi.fn().mockResolvedValue(undefined) },
  );
  const commit = vi.fn();
  const rollback = vi.fn();
  const database = Object.assign(
    vi.fn(() => ({ insert })),
    {
      transaction: vi.fn(async (callback) => {
        try {
          const result = await callback(transaction);
          commit();
          return result;
        } catch (error) {
          rollback();
          throw error;
        }
      }),
    },
  );
  return {
    insert,
    transaction,
    commit,
    rollback,
    database,
    queueNotifications: vi.fn(),
    author: vi.fn(),
    access: vi.fn(),
    deleteControle: vi.fn(),
    deletePrescription: vi.fn(),
    addCommentaire: vi.fn(),
    updateCommentaire: vi.fn(),
    updateAvis: vi.fn(),
    uploadAvis: vi.fn(),
    deleteAvis: vi.fn(),
    deleteDecision: vi.fn(),
    attachment: vi.fn(),
    bulk: vi.fn(),
  };
});

export { mocks };

vi.mock("@pitchou/server/database.ts", () => ({ directDatabaseConnection: mocks.database }));
vi.mock("@pitchou/server/dossierNotificationEmails/actions.ts", () => ({
  queueActionNotifications: mocks.queueNotifications,
}));
vi.mock("#lib/server/auth.ts", () => ({
  requireUserId: () => 7,
  requireDossierAccess: mocks.access,
  requireDossierWriteAccess: mocks.access,
  lockDossierAccess: vi.fn(),
}));
vi.mock("@pitchou/server/database/personne.ts", () => ({ getUserById: mocks.author }));
vi.mock("@pitchou/server/database/controle.ts", () => ({
  getDossierIdFromControle: async () => 42,
  deleteControle: mocks.deleteControle,
}));
vi.mock("@pitchou/server/database/prescription.ts", () => ({
  getDossierIdFromPrescription: async () => 42,
  deletePrescription: mocks.deletePrescription,
  addPrescriptionsEtControles: mocks.bulk,
}));
vi.mock("@pitchou/server/database/commentaire.ts", () => ({
  addCommentaireFromCap: mocks.addCommentaire,
  updateCommentaireFromCap: mocks.updateCommentaire,
  deleteCommentaireFromCap: vi.fn(),
  getDossierCommentaires: vi.fn(),
}));
vi.mock("@pitchou/server/database/avis_expert.ts", () => ({
  getDossierIdFromAvisExpert: async () => 42,
  addOrUpdateAvisExpert: mocks.updateAvis,
  addOrUpdateAvisExpertWithFichiers: mocks.uploadAvis,
  deleteAvisExpert: mocks.deleteAvis,
}));
vi.mock("@pitchou/server/database/decision_administrative.ts", () => ({
  getDossierIdFromDecisionAdministrative: async () => 42,
  deleteDecisionAdministrative: mocks.deleteDecision,
}));
vi.mock("@pitchou/server/database/other_attachment.ts", () => ({
  addOtherAttachment: mocks.attachment,
}));

export function event(body: unknown = {}) {
  return {
    url: new URL("http://localhost/"),
    params: {
      dossierId: "42",
      controleId: "controle",
      prescriptionId: "prescription",
      avisExpertId: "avis",
      decisionAdministrativeId: "decision",
    },
    request: new Request("http://localhost/", {
      method: "POST",
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),
  } as never;
}

/** A file reference as the browser sends it once the upload to storage is done. */
export const uploadedFichier = { id: "0f4b1e3c-7d2a-4c5e-9b1f-2a3c4d5e6f70", name: "avis.pdf" };

export function avisBody(withFile = false) {
  return {
    dossier: 42,
    id: "avis",
    expert: "CNPN",
    ...(withFile ? { avis_fichier_upload: uploadedFichier } : {}),
  };
}

export const comment = { id: "11111111-1111-4111-8111-111111111111", content: "Comment" };
export const prescriptions = [
  {
    decision_administrative: "00000000-0000-4000-8000-000000000002",
    article_number: "1",
    controles: [{ result: "Conforme" }],
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.insert.mockReset().mockResolvedValue(undefined);
  mocks.author.mockReset().mockResolvedValue({ id: 7 });
  mocks.access.mockReset().mockResolvedValue(42);
  mocks.updateCommentaire.mockReset().mockResolvedValue(true);
  mocks.addCommentaire.mockResolvedValue(comment);
  mocks.attachment.mockResolvedValue(["attachment-id"]);
  mocks.bulk.mockReset().mockResolvedValue(undefined);
});
