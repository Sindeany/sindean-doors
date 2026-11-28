import { canUseStockDesk } from "@/lib/staffDeskNav";

export type StockDeskShell = "loading" | "staff" | "admin" | "forbidden" | "login";

/**
 * Which shell a stock page renders.
 * A permitted staff session wins; the legacy admin session is the fallback;
 * a staff session without the role sees a forbidden notice; no session goes to staff login.
 */
export function stockDeskShell(input: {
  staffLoading: boolean;
  staffRoles: readonly string[] | null;
  adminChecking: boolean;
  adminLoggedIn: boolean;
}): StockDeskShell {
  if (input.staffLoading || input.adminChecking) return "loading";
  if (input.staffRoles && canUseStockDesk(input.staffRoles)) return "staff";
  if (input.adminLoggedIn) return "admin";
  if (input.staffRoles) return "forbidden";
  return "login";
}
