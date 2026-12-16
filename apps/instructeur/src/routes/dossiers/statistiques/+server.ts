import { json, error } from "@sveltejs/kit";
import { isCalendarDate } from "@pitchou/common/calendarDate.ts";
import { requireUserId } from "#lib/server/auth.ts";
import { getDossierStats } from "@pitchou/server/database/dossier/stats.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ locals, url }) => {
  const userId = requireUserId(locals);
  const today = url.searchParams.get("today");
  const recentSince = new Date(url.searchParams.get("recentSince") ?? "");
  if (
    !isCalendarDate(today) ||
    Number(today.slice(0, 4)) < 2 ||
    !Number.isFinite(recentSince.getTime())
  ) {
    error(400, "Date de référence invalide.");
  }
  return json(await getDossierStats(userId, { today, recentSince }));
};
