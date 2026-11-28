/**
 * Rate limiting for sensitive tRPC authentication procedures.
 *
 * tRPC procedure paths look like `/staffAuth.login` (batched: `/a.login,b.query`),
 * so an Express mount such as `app.use("/api/trpc/staffAuth", limiter)` never
 * matches. This guard reads the procedure names from the request path instead.
 *
 * Policy:
 * - A request that contains a sensitive auth procedure must contain only that
 *   one procedure. Batching cannot multiply attempts inside one HTTP request.
 * - Credential procedures: failed attempts are limited per IP, and per
 *   (IP + procedure + account). Successful requests do not consume the budget.
 *   The per-account bucket includes the client IP, so a stranger cannot lock a
 *   legitimate user out from another address.
 * - Registration procedures: limited per IP.
 *
 * The client IP is `req.ip`, which Express derives from the configured
 * `trust proxy` setting. Forwarded-for entries to the left of the trusted
 * proxy hops are ignored.
 *
 * Counters live in process memory (single instance deployment).
 */
import { Router } from "express";
import type { Request, RequestHandler, Response } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

export type AuthProcedureKind = "credential" | "registration";

export type AuthProcedureSpec = {
  kind: AuthProcedureKind;
  /** Input field that identifies the targeted account, when the procedure has one. */
  accountField?: "loginName" | "email";
};

export const AUTH_PROCEDURES: Readonly<Record<string, AuthProcedureSpec>> = {
  "adminAuth.login": { kind: "credential" },
  "staffAuth.login": { kind: "credential", accountField: "loginName" },
  "users.login": { kind: "credential", accountField: "email" },
  "suppliers.login": { kind: "credential", accountField: "email" },
  "distributors.login": { kind: "credential", accountField: "email" },
  // Verifies the current password, so it is a guessing surface for a hijacked session.
  "distributors.updatePassword": { kind: "credential" },
  "users.register": { kind: "registration", accountField: "email" },
  "suppliers.register": { kind: "registration", accountField: "email" },
  "distributors.register": { kind: "registration", accountField: "email" },
};

export type AuthGuardOptions = {
  windowMs?: number;
  /** Failed credential attempts per IP per window (all accounts together). */
  credentialIpLimit?: number;
  /** Failed credential attempts per IP + procedure + account per window. */
  accountFailureLimit?: number;
  /** Registration requests per IP per window. */
  registrationLimit?: number;
  /** Return true to skip the rate limiters (automated local E2E only). Batch isolation is never skipped. */
  bypass?: () => boolean;
};

const DEFAULTS = {
  windowMs: 15 * 60 * 1000,
  credentialIpLimit: 20,
  accountFailureLimit: 5,
  registrationLimit: 10,
} as const;

type ResolvedAuthCall = {
  name: string;
  spec: AuthProcedureSpec;
  account: string;
};

const RESOLVED = Symbol.for("sindean.trpcAuthCall");
type GuardedRequest = Request & { [RESOLVED]?: ResolvedAuthCall };

/**
 * Procedure names in a tRPC request path. Decodes repeatedly (bounded) so a
 * percent-encoded comma cannot hide an extra procedure, and splits on commas
 * whether or not `batch=1` is present. Over-detection is harmless: tRPC itself
 * returns NOT_FOUND for names it cannot resolve.
 */
export function parseTrpcProcedures(path: string): string[] {
  let decoded = path;
  for (let i = 0; i < 3; i += 1) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      break;
    }
  }
  return decoded
    .replace(/^\/+/, "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function normalizeAccount(value: unknown): string {
  if (typeof value !== "string") return "-";
  const normalized = value.normalize("NFKC").trim().toLowerCase().slice(0, 100);
  return normalized.length > 0 ? normalized : "-";
}

function inputOf(req: Request): Record<string, unknown> | null {
  const body: unknown = req.body;
  if (!body || typeof body !== "object") return null;
  const isBatch = req.query?.batch === "1";
  const entry = isBatch ? (body as Record<string, unknown>)["0"] : body;
  if (!entry || typeof entry !== "object") return null;
  const record = entry as Record<string, unknown>;
  const payload = "json" in record ? record.json : record;
  return payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
}

function sendTrpcError(
  req: Request,
  res: Response,
  callCount: number,
  status: number,
  trpcCode: string,
  rpcCode: number,
  message: string
): void {
  const error = {
    error: { json: { message, code: rpcCode, data: { code: trpcCode, httpStatus: status } } },
  };
  res.status(status);
  res.json(req.query?.batch === "1" ? Array.from({ length: Math.max(1, callCount) }, () => error) : error);
}

function clientIp(req: Request): string {
  return ipKeyGenerator(req.ip ?? "unknown");
}

export function createTrpcAuthGuard(options: AuthGuardOptions = {}): Router {
  const windowMs = options.windowMs ?? DEFAULTS.windowMs;
  const credentialIpLimit = options.credentialIpLimit ?? DEFAULTS.credentialIpLimit;
  const accountFailureLimit = options.accountFailureLimit ?? DEFAULTS.accountFailureLimit;
  const registrationLimit = options.registrationLimit ?? DEFAULTS.registrationLimit;
  const bypass = options.bypass ?? (() => false);

  const resolved = (req: Request): ResolvedAuthCall | undefined => (req as GuardedRequest)[RESOLVED];

  const limited = (req: Request, res: Response): void => {
    res.setHeader("Retry-After", String(Math.ceil(windowMs / 1000)));
    sendTrpcError(
      req,
      res,
      1,
      429,
      "TOO_MANY_REQUESTS",
      -32029,
      "محاولات كثيرة، يرجى المحاولة لاحقاً"
    );
  };

  const make = (
    kind: AuthProcedureKind,
    limit: number,
    key: (req: Request, call: ResolvedAuthCall) => string,
    skipSuccessfulRequests: boolean
  ) =>
    rateLimit({
      windowMs,
      limit,
      standardHeaders: true,
      legacyHeaders: false,
      skipSuccessfulRequests,
      keyGenerator: (req) => key(req, resolved(req)!),
      skip: (req) => bypass() || resolved(req)?.spec.kind !== kind,
      handler: limited,
    });

  const credentialIp = make("credential", credentialIpLimit, (req) => `ip:${clientIp(req)}`, true);
  const credentialAccount = make(
    "credential",
    accountFailureLimit,
    (req, call) => `acct:${clientIp(req)}|${call.name}|${call.account}`,
    true
  );
  const registrationIp = make("registration", registrationLimit, (req) => `reg:${clientIp(req)}`, false);

  const classify: RequestHandler = (req, res, next) => {
    const names = parseTrpcProcedures(req.path);
    const sensitive = names.find((name) => Object.prototype.hasOwnProperty.call(AUTH_PROCEDURES, name));
    if (!sensitive) return next();
    if (names.length !== 1) {
      return sendTrpcError(
        req,
        res,
        names.length,
        400,
        "BAD_REQUEST",
        -32600,
        "لا يمكن تجميع إجراءات المصادقة مع غيرها في طلب واحد"
      );
    }
    const spec = AUTH_PROCEDURES[sensitive]!;
    const input = inputOf(req);
    const account = spec.accountField ? normalizeAccount(input?.[spec.accountField]) : "-";
    (req as GuardedRequest)[RESOLVED] = { name: sensitive, spec, account };
    next();
  };

  const router = Router();
  router.use(classify, credentialIp, credentialAccount, registrationIp);
  return router;
}

/**
 * Number of trusted reverse-proxy hops in front of the app.
 * Unset: 1 in production (one Coolify/Traefik hop, so req.ip is the client),
 * 0 otherwise (a directly exposed process ignores X-Forwarded-For).
 * Set TRUST_PROXY_HOPS=0 in production too when nothing proxies the app.
 * Values outside 0..5 fall back to 1.
 */
export function resolveTrustProxyHops(
  raw: string | undefined,
  nodeEnv: string | undefined = process.env.NODE_ENV
): number {
  if (raw === undefined || raw.trim() === "") return nodeEnv === "production" ? 1 : 0;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 5 ? parsed : 1;
}
