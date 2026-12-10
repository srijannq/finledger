import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { z } from "zod";
import { getActiveCycleMonth, todayISO } from "../../shared/periods.ts";
import {
  createSessionToken,
  generateRecoveryCode,
  hashSecret,
  normalizeRecoveryCode,
  randomHex,
  timingSafeStringEqual,
  verifySecret,
  verifySessionToken,
} from "../crypto.ts";
import { DEFAULT_CATEGORIES } from "../defaults.ts";
import {
  checkRateLimit,
  clearRateLimit,
  clearSessionCookie,
  getAuthConfig,
  recordFailedAttempt,
  requireAuth,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  type AppContext,
} from "../middleware.ts";

const authRoutes = new Hono<AppContext>();

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password is too long");

const setupSchema = z.object({
  password: passwordSchema,
});

const loginSchema = z.object({
  password: z.string().min(1, "Password is required").max(128),
});

const recoverSchema = z.object({
  recoveryCode: z.string().min(4, "Recovery code is required").max(128),
  newPassword: passwordSchema,
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required").max(128),
  newPassword: passwordSchema,
});

async function fetchActiveCycleMonth(db: D1Database): Promise<string> {
  const anchors = await db
    .prepare(
      `SELECT date, accounting_month AS accountingMonth
       FROM transactions
       WHERE starts_cycle = 1
       ORDER BY date DESC, created_at DESC
       LIMIT 12`,
    )
    .all<{ date: string; accountingMonth: string }>();
  return getActiveCycleMonth(anchors.results, todayISO()).accountingMonth;
}

authRoutes.get("/status", async (c) => {
  const config = await getAuthConfig(c.env.DB);
  if (!config) {
    return c.json({ initialized: false, authenticated: false });
  }
  const token = getCookie(c, SESSION_COOKIE_NAME);
  const authenticated = await verifySessionToken(token, config.session_secret);
  const activeCycleMonth = authenticated
    ? await fetchActiveCycleMonth(c.env.DB)
    : undefined;
  return c.json({
    initialized: true,
    authenticated,
    fiscalYearMode: authenticated ? config.fiscal_year_mode : undefined,
    activeCycleMonth,
  });
});

authRoutes.post("/setup", async (c) => {
  const existing = await getAuthConfig(c.env.DB);
  if (existing) {
    return c.json({ error: "FinLedger is already initialized" }, 409);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = setupSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, 400);
  }

  const recoveryCode = generateRecoveryCode();
  const [passwordHash, recoveryCodeHash] = await Promise.all([
    hashSecret(parsed.data.password),
    hashSecret(recoveryCode),
  ]);
  const sessionSecret = randomHex(32);
  const now = new Date().toISOString();

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO auth_config (
        id, password_hash, recovery_code_hash, session_secret,
        fiscal_year_mode, overall_monthly_budget_paise, created_at, updated_at
      ) VALUES (1, ?, ?, ?, 'calendar', 0, ?, ?)`,
    ).bind(passwordHash, recoveryCodeHash, sessionSecret, now, now),
    ...DEFAULT_CATEGORIES.map((cat) =>
      c.env.DB.prepare(
        `INSERT OR IGNORE INTO categories (id, name, type, color, icon, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(cat.id, cat.name, cat.type, cat.color, cat.icon, cat.sortOrder, now),
    ),
  ];

  await c.env.DB.batch(statements);

  const token = await createSessionToken(sessionSecret);
  setSessionCookie(c, token);

  return c.json({ initialized: true, authenticated: true, recoveryCode }, 201);
});

authRoutes.post("/login", async (c) => {
  const allowed = await checkRateLimit(c);
  if (!allowed) {
    return c.json(
      { error: "Too many login attempts. Please wait 15 minutes or use your recovery code." },
      429,
    );
  }

  const config = await getAuthConfig(c.env.DB);
  if (!config) {
    return c.json({ error: "App is not initialized yet" }, 400);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, 400);
  }

  const valid = await verifySecret(parsed.data.password, config.password_hash);
  if (!valid) {
    await recordFailedAttempt(c);
    return c.json({ error: "Incorrect password" }, 401);
  }

  await clearRateLimit(c);
  const token = await createSessionToken(config.session_secret);
  setSessionCookie(c, token);
  const activeCycleMonth = await fetchActiveCycleMonth(c.env.DB);

  return c.json({
    authenticated: true,
    fiscalYearMode: config.fiscal_year_mode,
    activeCycleMonth,
  });
});

authRoutes.post("/logout", (c) => {
  clearSessionCookie(c);
  return c.json({ ok: true });
});

authRoutes.post("/recover", async (c) => {
  const allowed = await checkRateLimit(c);
  if (!allowed) {
    return c.json(
      { error: "Too many recovery attempts. Please wait 15 minutes before trying again." },
      429,
    );
  }

  const config = await getAuthConfig(c.env.DB);
  if (!config) {
    return c.json({ error: "App is not initialized yet" }, 400);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = recoverSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, 400);
  }

  const normalized = normalizeRecoveryCode(parsed.data.recoveryCode);
  let verified = await verifySecret(normalized, config.recovery_code_hash);

  if (!verified && c.env.EMERGENCY_RESET_KEY && c.env.EMERGENCY_RESET_KEY.length >= 8) {
    verified = await timingSafeStringEqual(
      parsed.data.recoveryCode.trim(),
      c.env.EMERGENCY_RESET_KEY.trim(),
    );
  }

  if (!verified) {
    await recordFailedAttempt(c);
    return c.json({ error: "Invalid recovery code" }, 401);
  }

  await clearRateLimit(c);

  const nextRecoveryCode = generateRecoveryCode();
  const [nextPasswordHash, nextRecoveryHash] = await Promise.all([
    hashSecret(parsed.data.newPassword),
    hashSecret(nextRecoveryCode),
  ]);
  const nextSessionSecret = randomHex(32);
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `UPDATE auth_config
     SET password_hash = ?, recovery_code_hash = ?, session_secret = ?, updated_at = ?
     WHERE id = 1`,
  )
    .bind(nextPasswordHash, nextRecoveryHash, nextSessionSecret, now)
    .run();

  const token = await createSessionToken(nextSessionSecret);
  setSessionCookie(c, token);
  const activeCycleMonth = await fetchActiveCycleMonth(c.env.DB);

  return c.json({
    authenticated: true,
    recoveryCode: nextRecoveryCode,
    fiscalYearMode: config.fiscal_year_mode,
    activeCycleMonth,
  });
});

authRoutes.post("/change-password", requireAuth, async (c) => {
  const config = c.get("authConfig");
  const body = await c.req.json().catch(() => null);
  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, 400);
  }

  const valid = await verifySecret(parsed.data.currentPassword, config.password_hash);
  if (!valid) {
    return c.json({ error: "Current password is incorrect" }, 401);
  }

  const nextPasswordHash = await hashSecret(parsed.data.newPassword);
  const nextSessionSecret = randomHex(32);
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `UPDATE auth_config
     SET password_hash = ?, session_secret = ?, updated_at = ?
     WHERE id = 1`,
  )
    .bind(nextPasswordHash, nextSessionSecret, now)
    .run();

  const token = await createSessionToken(nextSessionSecret);
  setSessionCookie(c, token);

  return c.json({ ok: true });
});

authRoutes.post("/regenerate-recovery", requireAuth, async (c) => {
  const nextRecoveryCode = generateRecoveryCode();
  const nextRecoveryHash = await hashSecret(nextRecoveryCode);
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `UPDATE auth_config SET recovery_code_hash = ?, updated_at = ? WHERE id = 1`,
  )
    .bind(nextRecoveryHash, now)
    .run();

  return c.json({ recoveryCode: nextRecoveryCode });
});

export default authRoutes;
