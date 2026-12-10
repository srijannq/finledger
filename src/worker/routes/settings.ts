import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, type AppContext } from "../middleware.ts";

const settingsRoutes = new Hono<AppContext>();
settingsRoutes.use("*", requireAuth);

const patchSettingsSchema = z.object({
  fiscalYearMode: z.enum(["calendar", "india_fy"]).optional(),
  overallMonthlyBudgetPaise: z.number().int().min(0).max(1_000_000_000_00).optional(),
});

settingsRoutes.get("/", (c) => {
  const authConfig = c.get("authConfig");
  return c.json({
    fiscalYearMode: authConfig.fiscal_year_mode,
    overallMonthlyBudgetPaise: authConfig.overall_monthly_budget_paise,
  });
});

settingsRoutes.patch("/", async (c) => {
  const authConfig = c.get("authConfig");
  const body = await c.req.json().catch(() => null);
  const parsed = patchSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid settings" }, 400);
  }

  const nextMode = parsed.data.fiscalYearMode ?? authConfig.fiscal_year_mode;
  const nextOverallBudget =
    parsed.data.overallMonthlyBudgetPaise ?? authConfig.overall_monthly_budget_paise;
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `UPDATE auth_config
     SET fiscal_year_mode = ?, overall_monthly_budget_paise = ?, updated_at = ?
     WHERE id = 1`,
  )
    .bind(nextMode, nextOverallBudget, now)
    .run();

  return c.json({
    fiscalYearMode: nextMode,
    overallMonthlyBudgetPaise: nextOverallBudget,
  });
});

export default settingsRoutes;
