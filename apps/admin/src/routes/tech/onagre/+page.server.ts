import { loadWorkspace } from "@pitchou/server/onagre/workspace.ts";
import type { PageServerLoad } from "./$types";
export { actions } from "../../onagre/+page.server.ts";
export const load: PageServerLoad = async ({ url }) => {
  return {
    ...(await loadWorkspace(url)),
    deploymentRole: process.env.ONAGRE_DEPLOYMENT_ROLE === "rehearsal" ? "rehearsal" : "workspace",
  };
};
