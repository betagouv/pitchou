import { createHash } from "node:crypto";
import type { UploadedFichier } from "@pitchou/types/API_Pitchou.ts";

// Admin can upload before the dossier exists. Instructeur always signs for a specific dossier.
export type UploadScope =
  | { app: "admin"; userId: number }
  | { app: "instructeur"; userId: number; dossier: number };

export type ScopedUpload = UploadedFichier & { scope: UploadScope };

// Use the same authenticated context for signing, inspection, copying and cleanup.
// Never fall back to a legacy key. Those objects have no verifiable owner.
export function pendingKey(id: string, scope: UploadScope): string {
  // Keep account and dossier identifiers out of signed URLs and storage logs.
  const key = createHash("sha256")
    .update(
      JSON.stringify([
        scope.app,
        scope.userId,
        scope.app === "instructeur" ? scope.dossier : null,
        id.toLowerCase(),
      ]),
    )
    .digest("hex");
  return `pending/${key}`;
}
