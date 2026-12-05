import { error, json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { requireSecret } from "#lib/server/auth.ts";
import { verifySecretGeoMCE } from "@pitchou/server/database/capability_geomce.ts";
import { generateDeclarationGeoMCE } from "@pitchou/server/database/geomce.ts";
import type { CapabilityGeomceSecret } from "@pitchou/types/database/public/CapabilityGeomce.ts";

export const GET: RequestHandler = async ({ url }) => {
  const secret = requireSecret(url) as CapabilityGeomceSecret;

  try {
    await verifySecretGeoMCE(secret);
  } catch {
    error(403, "Le paramètre « secret » est invalide. Contactez l’équipe Pitchou.");
  }

  try {
    return json(await generateDeclarationGeoMCE());
  } catch {
    console.error("Échec de la génération de la déclaration GeoMCE.");
    error(500, "Impossible de générer la déclaration GeoMCE.");
  }
};
