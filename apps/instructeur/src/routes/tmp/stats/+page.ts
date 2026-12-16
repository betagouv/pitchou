import { subYears } from "date-fns";
import { calendarDateLabel } from "@pitchou/common/calendarDate.ts";
import { error } from "@sveltejs/kit";
import type { getDossierStats } from "@pitchou/server/database/dossier/stats.ts";
import type { PageLoad } from "./$types";

export const load = (async ({ fetch }) => {
  // Retain the browser's calendar boundaries, including for overseas users.
  const now = new Date();
  const params = new URLSearchParams({
    today: calendarDateLabel(now),
    recentSince: subYears(now, 3).toISOString(),
  });
  const response = await fetch("/dossiers/statistiques?" + params);
  if (!response.ok) error(response.status, "Impossible de charger les statistiques.");
  const stats: Awaited<ReturnType<typeof getDossierStats>> = await response.json();
  return { hideNav: true, stats, year: now.getFullYear() };
}) satisfies PageLoad;
