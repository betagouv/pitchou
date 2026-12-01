import type {
  ExternalApiRequestInitializer,
  ExternalApiRequestRequestId,
} from "@pitchou/types/database/public/ExternalApiRequest.ts";
import type { ExternalApiIdentity } from "../externalApi.ts";
import { directDatabaseConnection } from "../connection.ts";

export async function recordExternalApiRequest({
  requestId,
  requestedAt,
  method,
  endpoint,
  status,
  durationMs,
  identity,
  dossierId,
  groupeId,
  fileId,
}: {
  requestId: ExternalApiRequestRequestId;
  requestedAt: Date;
  method: string;
  endpoint: string | null;
  status: number;
  durationMs: number;
  identity?: ExternalApiIdentity;
  dossierId?: number;
  groupeId?: string;
  fileId?: string;
}) {
  await directDatabaseConnection<ExternalApiRequestInitializer>("external_api_request")
    .insert({
      request_id: requestId,
      requested_at: requestedAt,
      method,
      endpoint,
      status,
      duration_ms: durationMs,
      user_id: identity?.kind === "personal" ? identity.userId : null,
      client_id: identity?.kind === "service" ? identity.clientId : null,
      key_id: identity?.keyId ?? null,
      dossier_id: dossierId ?? null,
      groupe_id: groupeId ?? null,
      file_id: fileId ?? null,
    })
    .timeout(3000, { cancel: true });
}
