/**
 * HTTP wiring for the tRPC API: request context, auth rate limiting, and batch limits.
 * Kept separate from index.ts so the exact production wiring can be tested.
 */
import type { Express } from "express";
import type { AnyRouter } from "@trpc/server";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { MAX_TRPC_BATCH_SIZE } from "../shared/trpc-limits.js";
import { staffSessionTokenFromRequest } from "./staff-sessions.js";
import { createTrpcAuthGuard, type AuthGuardOptions } from "./trpc-auth-guard.js";
import type { Context } from "./trpc.js";

export function createTrpcContext({ req, res }: CreateExpressContextOptions): Context {
  return {
    // Admin: httpOnly cookie (preferred) or header (backward compat for tooling)
    adminToken:
      (req.cookies?.adminSession as string | undefined) ??
      (req.headers["x-admin-token"] as string | undefined),
    // User, supplier, distributor: httpOnly cookies only (Batch 2/3 auth hardening)
    userToken: req.cookies?.userSession as string | undefined,
    supplierToken: req.cookies?.supplierSession as string | undefined,
    distributorToken: req.cookies?.distributorSession as string | undefined,
    staffToken: staffSessionTokenFromRequest(req),
    req,
    res,
  };
}

/**
 * Mounts /api/trpc. Call after the JSON body parser and cookie parser:
 * the auth guard reads the parsed body to bucket attempts per account.
 */
export function mountTrpcApi(
  app: Express,
  router: AnyRouter,
  options: {
    authGuard?: AuthGuardOptions;
    onError?: (opts: { path: string | undefined; error: { message: string; cause?: unknown } }) => void;
  } = {}
): void {
  app.use(
    "/api/trpc",
    createTrpcAuthGuard(options.authGuard),
    createExpressMiddleware({
      router,
      createContext: createTrpcContext,
      maxBatchSize: MAX_TRPC_BATCH_SIZE,
      onError: options.onError,
    })
  );
}
