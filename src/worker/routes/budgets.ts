import { Hono } from "hono";
import { z } from "zod";
import { getMonthLabel, toYearMonth } from "../../shared/periods.ts";
import type { BudgetItem, BudgetsResponse } from "../../shared/types.ts";
import { requireAuth, type AppContext } from "../middleware.ts";

const budgetRoutes = new Hono<AppContext>();
budgetRoutes.use("*", requireAuth);

const upsertBudgetSchema = z.object({
  categoryId: z.string().min(1),
  monthlyLimitPaise: z.number().int().positive("Limit must be greater than zero").max(1_000_000_000_00),
});

budgetRoutes.get("/", async (c) => {
  const authConfig = c.get("authConfig");
  const now = new Date();
  const year = Math.min(2100, Math.max(2000, Number(c.req.query("year")) || now.getFullYear()));
  const month = Math.min(12, Math.max(1, Number(c.req.query("month")) || now.getMonth() + 1));

  const targetYm = toYearMonth(year, month);

  const [overallSpentRow, rows] = await Promise.all([
    c.env.DB.prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE type = 'expense' AND accounting_month = ?`,
    )
      .bind(targetYm)
      .first<{ total: number }>(),
    c.env.DB.prepare(
      `SELECT b.id, b.category_id, c.name AS category_name, c.color AS category_color,
              c.icon AS category_icon, b.monthly_limit_paise,
              COALESCE((
                SELECT SUM(t.amount_paise)
                FROM transactions t
                WHERE t.category_id = b.category_id
                  AND t.type = 'expense'
                  AND t.accounting_month = ?
              ), 0) AS spent_paise
       FROM budgets b
       JOIN categories c ON c.id = b.category_id
       ORDER BY c.sort_order ASC, c.name ASC`,
    )
      .bind(targetYm)
      .all<{
        id: string;
        category_id: string;
        category_name: string;
        category_color: string;
        category_icon: string;
        monthly_limit_paise: number;
        spent_paise: number;
      }>(),
  ]);

  const items: BudgetItem[] = rows.results.map((r) => ({
    id: r.id,
    categoryId: r.category_id,
    categoryName: r.category_name,
    categoryColor: r.category_color,
    categoryIcon: r.category_icon,
    monthlyLimitPaise: r.monthly_limit_paise,
    spentPaise: r.spent_paise,
    percentUsed: Number(((r.spent_paise / r.monthly_limit_paise) * 100).toFixed(1)),
  }));

  const overallLimitPaise = authConfig.overall_monthly_budget_paise;
  const overallSpentPaise = overallSpentRow?.total ?? 0;

  const payload: BudgetsResponse = {
    year,
    month,
    monthLabel: getMonthLabel(year, month),
    overallLimitPaise,
    overallSpentPaise,
    overallPercentUsed:
      overallLimitPaise > 0
        ? Number(((overallSpentPaise / overallLimitPaise) * 100).toFixed(1))
        : 0,
    items,
  };

  return c.json(payload);
});

budgetRoutes.put("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = upsertBudgetSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid budget" }, 400);
  }

  const cat = await c.env.DB.prepare(
    "SELECT id, type FROM categories WHERE id = ?",
  )
    .bind(parsed.data.categoryId)
    .first<{ id: string; type: string }>();

  if (!cat || cat.type !== "expense") {
    return c.json({ error: "Budgets can only be set on expense categories" }, 400);
  }

  const now = new Date().toISOString();
  const existing = await c.env.DB.prepare(
    "SELECT id FROM budgets WHERE category_id = ?",
  )
    .bind(parsed.data.categoryId)
    .first<{ id: string }>();

  if (existing) {
    await c.env.DB.prepare(
      "UPDATE budgets SET monthly_limit_paise = ?, updated_at = ? WHERE id = ?",
    )
      .bind(parsed.data.monthlyLimitPaise, now, existing.id)
      .run();
    return c.json({ id: existing.id });
  }

  const id = `bud_${crypto.randomUUID()}`;
  await c.env.DB.prepare(
    `INSERT INTO budgets (id, category_id, monthly_limit_paise, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(id, parsed.data.categoryId, parsed.data.monthlyLimitPaise, now, now)
    .run();

  return c.json({ id }, 201);
});

budgetRoutes.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const result = await c.env.DB.prepare("DELETE FROM budgets WHERE id = ?")
    .bind(id)
    .run();
  if (!result.meta.changes) {
    return c.json({ error: "Budget not found" }, 404);
  }
  return c.json({ ok: true });
});

export default budgetRoutes;
