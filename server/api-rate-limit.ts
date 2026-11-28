/**
 * General /api rate limit.
 *
 * Factory devices share one public address, so a single IP bucket stalls every
 * desk. A verified staff or admin session is counted on its own key. Everyone
 * else (public site, customers, distributors, suppliers, missing or forged
 * cookies) stays on the client IP.
 *
 * Session checks are the same functions tRPC uses (validateStaffSession,
 * validateAdminSession). A cookie is never a key by itself.
 * Login limits (trpc-auth-guard) and the upload limiter are separate.
 */
import { createHash } from "crypto";
import type { Request, RequestHandler } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { validateAdminSession } from "./admin-sessions.js";
import { staffSessionTokenFromRequest, validateStaffSession } from "./staff-sessions.js";

export const GENERAL_API_WINDOW_MS = 15 * 60 * 1000;
/** Requests with no verified staff or admin session, per client IP. */
export const ANONYMOUS_API_LIMIT = 300;
/** Requests with a verified staff user or admin session. */
export const AUTHENTICATED_API_LIMIT = 3000;

const BUCKET = Symbol.for("sindean.generalApiRateBucket");

type RateBucket = { key: string; authenticated: boolean };
type BucketedRequest = Request & { [BUCKET]?: RateBucket };

export type StaffSessionCheck = (
  rawToken: string | undefined
) => Promise<{ userId: number } | null>;

export type AdminSessionCheck = (token: string) => Promise<boolean>;

export type GeneralApiLimiterOptions = {
  windowMs?: number;
  anonymousLimit?: number;
  authenticatedLimit?: number;
  /** When true, the limiter does not count the request (local E2E only). */
  skip?: () => boolean;
  validateStaffSession?: StaffSessionCheck;
  validateAdminSession?: AdminSessionCheck;
};

/**
 * Admin credential, matching createTrpcContext: httpOnly cookie, then
 * x-admin-token. A present cookie is the candidate even if it later fails
 * validation; it is not used as a rate-limit key until validateAdminSession.
 */
export function adminTokenFromRequest(req: Request): string | undefined {
  const cookie = req.cookies?.adminSession;
  if (typeof cookie === "string" && cookie.length > 0) return cookie;
  const header = req.headers["x-admin-token"];
  return typeof header === "string" && header.length > 0 ? header : undefined;
}

function sessionKey(kind: "staff" | "admin", value: string): string {
  return `${kind}:${createHash("sha256").update(value).digest("hex")}`;
}

function anonymousKey(req: Request): string {
  return `ip:${ipKeyGenerator(req.ip ?? "")}`;
}

export function createGeneralApiLimiter(options: GeneralApiLimiterOptions = {}): RequestHandler {
  const windowMs = options.windowMs ?? GENERAL_API_WINDOW_MS;
  const anonymousLimit = options.anonymousLimit ?? ANONYMOUS_API_LIMIT;
  const authenticatedLimit = options.authenticatedLimit ?? AUTHENTICATED_API_LIMIT;
  const skip = options.skip ?? (() => false);
  const validateStaff = options.validateStaffSession ?? validateStaffSession;
  const validateAdmin = options.validateAdminSession ?? validateAdminSession;

  async function bucketFor(req: Request): Promise<RateBucket> {
    const host = req as BucketedRequest;
    const cached = host[BUCKET];
    if (cached) return cached;

    const staff = await validateStaff(staffSessionTokenFromRequest(req));
    let resolved: RateBucket;
    if (staff) {
      resolved = { key: sessionKey("staff", String(staff.userId)), authenticated: true };
    } else {
      const adminToken = adminTokenFromRequest(req);
      if (adminToken && (await validateAdmin(adminToken))) {
        resolved = { key: sessionKey("admin", adminToken), authenticated: true };
      } else {
        resolved = { key: anonymousKey(req), authenticated: false };
      }
    }
    host[BUCKET] = resolved;
    return resolved;
  }

  return rateLimit({
    windowMs,
    limit: async (req) => ((await bucketFor(req)).authenticated ? authenticatedLimit : anonymousLimit),
    keyGenerator: async (req) => {
      const bucket = await bucketFor(req);
      // Anonymous fallback must use ipKeyGenerator(req.ip); a verified session key does not include the IP.
      if (!bucket.authenticated) return `ip:${ipKeyGenerator(req.ip ?? "")}`;
      return bucket.key;
    },
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: "Too many requests, please try again later.",
      retryAfter: "15 minutes",
    },
    skip: () => skip(),
  });
}
