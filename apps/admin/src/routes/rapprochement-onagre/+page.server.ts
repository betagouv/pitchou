import { listRapprochementProjets } from "@pitchou/server/onagre/rapprochement.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => ({ projets: await listRapprochementProjets() });
