import { error } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { requireUserId } from "#lib/server/auth.ts";
import { getDossiersForExport } from "@pitchou/server/database/dossier/export.ts";
import { dossiersExportTable } from "@pitchou/common/dossiersExport.ts";
import { tableToCsv, tableToOds } from "@pitchou/common/spreadsheet.ts";
import { readJsonObject, rejectUnknownProperties } from "#lib/server/requestValidation.ts";
import { readListQuery } from "#lib/server/dossierListRequest.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import { getDossiersListIds } from "@pitchou/server/database/dossier/list.ts";

export const POST: RequestHandler = async ({ url, request, locals }) => {
  const userId = requireUserId(locals);
  const scope = url.searchParams.get("scope");
  const format = url.searchParams.get("format");
  if (scope !== "service" && scope !== "followed" && scope !== "france")
    error(400, "Périmètre d'export invalide.");
  if (format !== "csv" && format !== "ods") error(400, "Format d'export invalide.");
  const bodyParameters = await readJsonObject(request);
  rejectUnknownProperties(bodyParameters, new Set(["dossierIds", "query"]));
  let selectedIds: DossierId[];
  if (Object.hasOwn(bodyParameters, "query")) {
    if (typeof bodyParameters.query !== "string" || Object.hasOwn(bodyParameters, "dossierIds")) {
      error(400, "Sélection d’export invalide.");
    }
    const params = new URLSearchParams(bodyParameters.query);
    // The export scope remains authoritative, even if a supplied query disagrees.
    params.set("localisation", scope === "france" ? "france" : "assigned");
    selectedIds = await readListQuery(
      getDossiersListIds(userId, params, scope === "followed" ? "followed" : "all"),
    );
  } else {
    const ids = bodyParameters.dossierIds;
    if (
      !Array.isArray(ids) ||
      !ids.every((id) => Number.isInteger(id) && id > 0 && id <= 2147483647)
    ) {
      error(400, "Liste de dossiers invalide.");
    }
    selectedIds = ids as DossierId[];
  }
  const dossiers = await getDossiersForExport(userId, scope, selectedIds);
  if (!dossiers) error(403, "Accès aux dossiers non autorisé.");
  const table = dossiersExportTable(dossiers);
  const body = format === "csv" ? tableToCsv(table) : await tableToOds(table);
  const prefix =
    scope === "followed"
      ? "mes-dossiers"
      : scope === "france"
        ? "tous-les-dossiers"
        : "dossiers-service";
  return new Response(body, {
    headers: {
      "Content-Type":
        format === "csv"
          ? "text/csv; charset=utf-8"
          : "application/vnd.oasis.opendocument.spreadsheet",
      "Content-Disposition": `attachment; filename="${prefix}-${new Date().toISOString().slice(0, 10)}.${format}"`,
      "Cache-Control": "private, no-store",
    },
  });
};
