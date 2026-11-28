// ── Env validation must run before anything else ─────────────────────────────
import "./env.js";

import express from "express";
import { createServer } from "http";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import { appRouter } from "./routers.js";
import { createGeneralApiLimiter } from "./api-rate-limit.js";
import { handleImageUpload } from "./upload-handler.js";
import { mountTrpcApi } from "./trpc-http.js";
import { resolveTrustProxyHops } from "./trpc-auth-guard.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  // Unset TRUST_PROXY_HOPS: 1 hop in production (Coolify/Traefik), 0 otherwise.
  // req.ip is the client only when this matches the proxies actually in front.
  app.set("trust proxy", resolveTrustProxyHops(process.env.TRUST_PROXY_HOPS));

  // Guard against unhandled URIError on malformed requests
  app.use((req, res, next) => {
    try {
      decodeURIComponent(req.path);
      next();
    } catch {
      res.status(400).send("Bad Request: Malformed URI");
    }
  });
  const server = createServer(app);

  // CORS: strict in production/staging and when NODE_ENV is unset; open only in explicit development
  const allowedOrigin = process.env.ALLOWED_ORIGIN;
  const isExplicitDev = process.env.NODE_ENV === "development";
  app.use(
    cors({
      origin: allowedOrigin ? allowedOrigin : (isExplicitDev ? true : false),
      credentials: true,
    })
  );

  // Rate Limiting: Active by default across production, staging, dev, and undefined NODE_ENV.
  // Bypassed ONLY in explicit automated local testing with both NODE_ENV === "test" AND E2E_TEST === "true".
  const shouldSkipRateLimit = () =>
    process.env.NODE_ENV === "test" && process.env.E2E_TEST === "true";

  // Cookies before the general limiter so a session can be verified. The cookie
  // value is not a rate-limit key until validateStaffSession / validateAdminSession.
  app.use(cookieParser());

  // General API: verified staff/admin sessions get their own bucket (3000 / 15 min).
  // Anonymous callers, including customers and distributors, stay on the client IP (300 / 15 min).
  const generalLimiter = createGeneralApiLimiter({ skip: shouldSkipRateLimit });

  // Auth rate limiting is applied per tRPC procedure in mountTrpcApi (trpc-auth-guard.ts).
  // Express path mounts such as "/api/trpc/staffAuth" do not match "/api/trpc/staffAuth.login".

  // Rate Limiting - Upload endpoint (unchanged: 10 / minute / IP, on top of the general limit)
  const uploadLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 10, // limit each IP to 10 uploads per minute
    message: {
      error: "Too many upload requests, please try again later.",
      retryAfter: "1 minute",
    },
    standardHeaders: true,
    legacyHeaders: false,
  });

  // Apply general rate limiting to all API routes
  app.use("/api", generalLimiter);

  // Apply upload rate limiting
  app.use("/api/upload", uploadLimiter);

  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: true, limit: "10mb" }));

  // Serve uploaded images (dev only)
  const uploadsDir = path.resolve(__dirname, "..", "uploads");
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
  app.use("/uploads", express.static(uploadsDir));

  // Upload endpoint: admin session required. JPEG, PNG, WebP, GIF — max 5 MB.
  app.post("/api/upload", (req, res) => {
    void handleImageUpload(req, res, uploadsDir);
  });

  // tRPC API: auth rate limiting (per procedure), batch size limit, and request context.
  mountTrpcApi(app, appRouter, {
    authGuard: { bypass: shouldSkipRateLimit },
    onError({ path, error }) {
      console.error(`[tRPC error] ${path}:`, error.message, error.cause);
    },
  });
  // Serve static files from dist/public in production
  const staticPath =
    process.env.NODE_ENV === "production"
      ? path.resolve(__dirname, "public")
      : path.resolve(__dirname, "..", "dist", "public");

  app.use(express.static(staticPath));

  // Handle client-side routing - serve index.html for all routes
  app.get("*", (_req, res) => {
    res.sendFile(path.join(staticPath, "index.html"));
  });

  // Global error handler for malformed URIs, etc.
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof URIError) {
      res.status(400).send("Bad Request");
      return;
    }
    next(err);
  });

  const port =
    process.env.PORT || (process.env.NODE_ENV === "production" ? 3000 : 3001);
  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

startServer().catch(console.error);
