import { listUnmatchedDossiersForAdmin } from "@pitchou/server/database/dossier_admin_list.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ url, depends }) => {
  depends("admin:directory", "admin:dossiers");
  return {
    unmatched: await listUnmatchedDossiersForAdmin(
      undefined,
      Number(url.searchParams.get("unmatchedPage")),
    ),
  };
};
