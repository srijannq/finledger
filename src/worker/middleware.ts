import type { Context, Next } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { SESSION_TTL_SECONDS, sha256Hex, verifySessionToken } from "./crypto.ts";

export type WorkerBindings = Env & {
  EMERGENCY_RESET_KEY?: string;
  GEMINI_API_KEY?: string;
};

export interface AppContext {
  Bindings: WorkerBindings;
  Variables: {
    authConfig: AuthConfigRow;
  };
}

export interface AuthConfigRow {
  id: number;
  password_hash: string;
  recovery_code_hash: string;
  session_secret: string;
  fiscal_year_mode: "calendar" | "india_fy";
  overall_monthly_budget_paise: number;
  created_at: string;
  updated_at: string;
}

export const SESSION_COOKIE_NAME = "finledger_session";

const RATE_LIMIT_WINDOW_SECONDS = 15 * 60;
const RATE_LIMIT_MAX_ATTEMPTS = 10;
const SCAN_RATE_LIMIT_MAX_REQUESTS = 20;

export async function securityHeaders(c: Context<AppContext>, next: Next) {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "no-referrer");
}

export async function requireSameOrigin(c: Context<AppContext>, next: Next) {
  const method = c.req.method.toUpperCase();
  if (method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE") {
    const originHeader = c.req.header("Origin");
    if (originHeader) {
      let requestOrigin = "";
      let headerOrigin = "";
      try {
        requestOrigin = new URL(c.req.url).origin;
        headerOrigin = new URL(originHeader).origin;
      } catch {
        return c.json({ error: "Forbidden cross-origin request" }, 403);
      }
      if (headerOrigin !== requestOrigin) {
        return c.json({ error: "Forbidden cross-origin request" }, 403);
      }
    }
  }
  await next();
}

export function isHttpsRequest(c: Context): boolean {
  try {
    return new URL(c.req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function setSessionCookie(c: Context, token: string): void {
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    secure: isHttpsRequest(c),
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: "/",
    secure: isHttpsRequest(c),
  });
}

export async function getAuthConfig(db: D1Database): Promise<AuthConfigRow | null> {
  return db
    .prepare("SELECT * FROM auth_config WHERE id = 1")
    .first<AuthConfigRow>();
}

export async function requireAuth(c: Context<AppContext>, next: Next) {
  const config = await getAuthConfig(c.env.DB);
  if (!config) {
    return c.json({ error: "App is not initialized" }, 401);
  }
  const token = getCookie(c, SESSION_COOKIE_NAME);
  const valid = await verifySessionToken(token, config.session_secret);
  if (!valid) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  c.set("authConfig", config);
  await next();
}

async function getClientIpHash(c: Context<AppContext>): Promise<string> {
  const ip =
    c.req.header("CF-Connecting-IP") ||
    c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "local";
  return sha256Hex(`finledger_rl:${ip}`);
}

export async function checkRateLimit(c: Context<AppContext>): Promise<boolean> {
  const ipHash = await getClientIpHash(c);
  const now = Math.floor(Date.now() / 1000);
  const row = await c.env.DB.prepare(
    "SELECT attempts, window_start FROM auth_rate_limits WHERE ip_hash = ?",
  )
    .bind(ipHash)
    .first<{ attempts: number; window_start: number }>();

  if (!row) return true;
  if (now - row.window_start > RATE_LIMIT_WINDOW_SECONDS) {
    await c.env.DB.prepare("DELETE FROM auth_rate_limits WHERE ip_hash = ?")
      .bind(ipHash)
      .run();
    return true;
  }
  return row.attempts < RATE_LIMIT_MAX_ATTEMPTS;
}

export async function recordFailedAttempt(c: Context<AppContext>): Promise<void> {
  const ipHash = await getClientIpHash(c);
  const now = Math.floor(Date.now() / 1000);
  const row = await c.env.DB.prepare(
    "SELECT attempts, window_start FROM auth_rate_limits WHERE ip_hash = ?",
  )
    .bind(ipHash)
    .first<{ attempts: number; window_start: number }>();

  if (!row || now - row.window_start > RATE_LIMIT_WINDOW_SECONDS) {
    await c.env.DB.prepare(
      "INSERT OR REPLACE INTO auth_rate_limits (ip_hash, attempts, window_start) VALUES (?, 1, ?)",
    )
      .bind(ipHash, now)
      .run();
  } else {
    await c.env.DB.prepare(
      "UPDATE auth_rate_limits SET attempts = attempts + 1 WHERE ip_hash = ?",
    )
      .bind(ipHash)
      .run();
  }
}

export async function clearRateLimit(c: Context<AppContext>): Promise<void> {
  const ipHash = await getClientIpHash(c);
  await c.env.DB.prepare("DELETE FROM auth_rate_limits WHERE ip_hash = ?")
    .bind(ipHash)
    .run();
}

export async function checkAndRecordScanRateLimit(
  c: Context<AppContext>,
): Promise<boolean> {
  const ip =
    c.req.header("CF-Connecting-IP") ||
    c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "local";
  const scanKey = await sha256Hex(`finledger_scan_rl:${ip}`);
  const now = Math.floor(Date.now() / 1000);

  const row = await c.env.DB.prepare(
    "SELECT attempts, window_start FROM auth_rate_limits WHERE ip_hash = ?",
  )
    .bind(scanKey)
    .first<{ attempts: number; window_start: number }>();

  if (!row || now - row.window_start > RATE_LIMIT_WINDOW_SECONDS) {
    await c.env.DB.prepare(
      "INSERT OR REPLACE INTO auth_rate_limits (ip_hash, attempts, window_start) VALUES (?, 1, ?)",
    )
      .bind(scanKey, now)
      .run();
    return true;
  }

  if (row.attempts >= SCAN_RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }

  await c.env.DB.prepare(
    "UPDATE auth_rate_limits SET attempts = attempts + 1 WHERE ip_hash = ?",
  )
    .bind(scanKey)
    .run();
  return true;
}
