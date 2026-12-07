import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { getLastSuccessfulDemarcheNumerique88444SynchronizationTimestamp } from "@pitchou/server/database.ts";

export const GET: RequestHandler = async () => {
  const timestamp = await getLastSuccessfulDemarcheNumerique88444SynchronizationTimestamp();
  return json(timestamp ? [{ success: true, timestamp: timestamp.toISOString() }] : []);
};
