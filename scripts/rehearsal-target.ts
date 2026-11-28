/**
 * Shared target guard for every MySQL rehearsal script.
 *
 * Rehearsals run only against the isolated local staging server (`sindian-local-mysql`,
 * published on 127.0.0.1:3318) and only inside disposable databases named `sindian_rh_*`.
 * The lab database `sindian_doors_staging` is read for before/after snapshots and copied,
 * never written. `sindian_doors` and every other container are refused.
 *
 * The server URL comes from REHEARSAL_MYSQL_URL (mysql://user:password@127.0.0.1:3318/).
 * Use a dedicated rehearsal account: ALL on `sindian\_rh\_%`.*, SELECT on the lab database.
 * No `.env` file is read.
 */
import { execFileSync } from "node:child_process";

export const REHEARSAL_ENV_KEY = "REHEARSAL_MYSQL_URL";
export const LOCAL_REHEARSAL_HOST = "127.0.0.1";
export const LOCAL_REHEARSAL_PORT = 3318;
export const LOCAL_REHEARSAL_CONTAINER = "sindian-local-mysql";
export const LAB_DATABASE = "sindian_doors_staging";
export const DISPOSABLE_PREFIX = "sindian_rh_";

const FORBIDDEN_DATABASES = new Set([
  "sindian_doors",
  LAB_DATABASE,
  "mysql",
  "sys",
  "information_schema",
  "performance_schema",
]);

export type RehearsalEndpoint = {
  host: typeof LOCAL_REHEARSAL_HOST;
  port: typeof LOCAL_REHEARSAL_PORT;
  user: string;
  password: string;
};

function fail(message: string): never {
  throw new Error(`MYSQL REHEARSAL BLOCKED: ${message}`);
}

/** Pure check of a rehearsal server URL. Opens nothing. */
export function inspectLocalRehearsalUrl(
  raw: string
): { ok: true; endpoint: RehearsalEndpoint } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, reason: "invalid-url" };
  }
  if (parsed.protocol !== "mysql:") return { ok: false, reason: "protocol" };
  if (parsed.hash) return { ok: false, reason: "fragment" };
  if (parsed.search) return { ok: false, reason: "query" };
  if (parsed.hostname !== LOCAL_REHEARSAL_HOST) return { ok: false, reason: "host" };
  if (parsed.port !== String(LOCAL_REHEARSAL_PORT)) return { ok: false, reason: "port" };
  if (decodeURIComponent(parsed.pathname.replace(/^\//, ""))) return { ok: false, reason: "database-path" };
  const user = decodeURIComponent(parsed.username);
  const password = decodeURIComponent(parsed.password);
  if (!user || !password) return { ok: false, reason: "credentials" };
  if (user === "root") return { ok: false, reason: "root-user" };
  if (user.length > 64 || /[\u0000\r\n]/.test(user + password)) return { ok: false, reason: "credentials" };
  return {
    ok: true,
    endpoint: { host: LOCAL_REHEARSAL_HOST, port: LOCAL_REHEARSAL_PORT, user, password },
  };
}

/** The port must be published on loopback by exactly one running container: sindian-local-mysql. */
export function assertLocalRehearsalContainer(): void {
  const listing = execFileSync("docker", ["ps", "--format", "{{.Names}}\t{{.Ports}}"], { encoding: "utf8" });
  const holders = listing
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes(`:${LOCAL_REHEARSAL_PORT}->`));
  if (holders.length !== 1) fail(`port ${LOCAL_REHEARSAL_PORT} is not published by exactly one container`);
  const [name, ports = ""] = holders[0]!.split("\t");
  if (name !== LOCAL_REHEARSAL_CONTAINER) fail(`port ${LOCAL_REHEARSAL_PORT} belongs to ${name}`);
  if (!ports.includes(`127.0.0.1:${LOCAL_REHEARSAL_PORT}->3306/tcp`)) fail("port is not bound to loopback");
  if (ports.includes("0.0.0.0:") || ports.includes("[::]:")) fail("container publishes a non-loopback address");
}

/** Validated endpoint from REHEARSAL_MYSQL_URL, after the container check. */
export function localRehearsalEndpoint(): RehearsalEndpoint {
  const raw = process.env[REHEARSAL_ENV_KEY];
  if (!raw) fail(`${REHEARSAL_ENV_KEY} is required`);
  const inspected = inspectLocalRehearsalUrl(raw);
  if (!inspected.ok) fail(`rehearsal URL rejected: ${inspected.reason}`);
  assertLocalRehearsalContainer();
  return inspected.endpoint;
}

export function assertDisposableName(name: string): string {
  if (!/^sindian_rh_[a-z0-9_]{1,52}$/.test(name) || FORBIDDEN_DATABASES.has(name)) {
    fail(`refusing database name ${name}`);
  }
  return name;
}

/** Server URL with no database selected. */
export function serverUrl(endpoint: RehearsalEndpoint): string {
  return `mysql://${encodeURIComponent(endpoint.user)}:${encodeURIComponent(endpoint.password)}@${endpoint.host}:${endpoint.port}/`;
}

export function disposableUrl(endpoint: RehearsalEndpoint, name: string): string {
  return `${serverUrl(endpoint)}${assertDisposableName(name)}`;
}

/** Read-only URL of the lab database, for snapshots and copies. */
export function labUrl(endpoint: RehearsalEndpoint): string {
  return `${serverUrl(endpoint)}${LAB_DATABASE}`;
}

export function redact(text: string, endpoint: RehearsalEndpoint | null): string {
  if (!endpoint?.password) return text;
  return text
    .split(endpoint.password)
    .join("[redacted]")
    .split(encodeURIComponent(endpoint.password))
    .join("[redacted]");
}
