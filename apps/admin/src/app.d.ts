import type { SessionUser } from "@pitchou/types/permissions.ts";
declare global {
  const __PITCHOU_ORIGIN__: string | null;
  namespace App {
    interface Locals {
      user: SessionUser | null;
      sessionReference?: string;
    }
    interface PageData {
      user?: Pick<SessionUser, "email" | "permissions"> | null;
      isAdmin?: boolean;
    }
  }
}
export {};
