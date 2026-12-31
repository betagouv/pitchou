import { getMaxUploadSizeBytes } from "@pitchou/server/upload.ts";

import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = ({ locals, cookies, depends }) => {
  depends("admin:directory");
  const account = locals.user;
  const isAdmin = account?.permissions.includes("admin:access") ?? false;
  return {
    user: account
      ? { email: account.email, permissions: isAdmin ? account.permissions : [] }
      : null,
    isAdmin,
    maxUploadSizeBytes: getMaxUploadSizeBytes(),
    sidebarCollapsed: cookies.get("pitchou-admin-sidebar") === "collapsed",
  };
};
