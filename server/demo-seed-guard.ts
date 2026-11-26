import { TRPCError } from "@trpc/server";

/** Demo rows are allowed only in an explicit non-production opt-in. */
export function assertDemoSeedAllowed(): void {
  const allowed =
    process.env.NODE_ENV !== "production" && process.env.ALLOW_DEMO_SEED === "true";
  if (allowed) return;
  throw new TRPCError({
    code: "FORBIDDEN",
    message: "البيانات التجريبية معطلة في هذه البيئة",
  });
}
