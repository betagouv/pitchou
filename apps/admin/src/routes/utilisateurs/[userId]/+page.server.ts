import { error } from "@sveltejs/kit";
import { getFirstLoginDate } from "@pitchou/server/database/aarri/firstLogin.ts";
import { loadUserDirectory } from "../directory.server.ts";
import type { PageServerLoad } from "./$types";
export const load: PageServerLoad = async ({ params, locals, url }) => {
  const { users, groups } = await loadUserDirectory(locals.user!.permissions);
  const current = users.find((user) => String(user.id) === params.userId);
  if (params.userId !== "nouveau" && !current) error(404, "Utilisateur introuvable");
  const firstLoginDate = current ? await getFirstLoginDate(current.id) : null;
  return { current, firstLoginDate, groups, returnTo: `/utilisateurs${url.search}` };
};
