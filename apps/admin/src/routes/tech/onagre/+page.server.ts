import { directDatabaseConnection as db } from "@pitchou/server/database.ts";
import { loadWorkspace } from "@pitchou/server/onagre/workspace.ts";
import { loadActivityWorkspace } from "@pitchou/server/onagre/activities.ts";
import type { PageServerLoad } from "./$types";
export { actions } from "../../onagre/+page.server.ts";
export const load: PageServerLoad = async ({ url }) => {
  const workspace = await loadWorkspace(url);
  return {
    ...workspace,
    activityWorkspace: ["activites", "correspondances"].includes(url.searchParams.get("tab") ?? "")
      ? await loadActivityWorkspace(db, workspace.mappings)
      : null,
    deploymentRole:
      process.env.ONAGRE_DEPLOYMENT_ROLE === "rehearsal" ? "rehearsal" : "workspace",
  };
};
