import { Hono } from "hono";
import { z } from "zod";
import { advanceRecurringDate, nextYearMonth, todayISO } from "../../shared/periods.ts";
import type {
  EntryType,
  PaymentMethod,
  RecurringFrequency,
  RecurringRule,
} from "../../shared/types.ts";
import { requireAuth, type AppContext } from "../middleware.ts";

const recurringRoutes = new Hono<AppContext>();
recurringRoutes.use("*", requireAuth);

const paymentMethods = ["UPI", "Card", "Bank", "Cash"] as const;

const recurringSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(80),
  type: z.enum(["income", "expense"]),
  amountPaise: z.number().int().positive("Amount must be greater than zero").max(1_000_000_000_00),
  categoryId: z.string().min(1),
  paymentMethod: z.enum(paymentMethods).nullable().optional().default(null),
  note: z.string().max(300).optional().default(""),
  frequency: z.enum(["monthly", "quarterly", "yearly"]),
  dayOfMonth: z.number().int().min(1).max(31),
  nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  active: z.boolean().optional().default(true),
  countsNextMonth: z.boolean().optional().default(false),
});

const logRecurringSchema = z.object({
  amountPaise: z.number().int().positive().max(1_000_000_000_00).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().max(300).optional(),
});

interface RecurringRow {
  id: string;
  title: string;
  type: EntryType;
  amount_paise: number;
  category_id: string;
  category_name: string;
  category_color: string;
  category_icon: string;
  payment_method: PaymentMethod | null;
  note: string;
  frequency: RecurringFrequency;
  day_of_month: number;
  next_due_date: string;
  last_logged_date: string | null;
  active: number;
  counts_next_month: number;
}

function mapRule(r: RecurringRow, today: string): RecurringRule {
  return {
    id: r.id,
    title: r.title,
    type: r.type,
    amountPaise: r.amount_paise,
    categoryId: r.category_id,
    categoryName: r.category_name,
    categoryColor: r.category_color,
    categoryIcon: r.category_icon,
    paymentMethod: r.payment_method,
    note: r.note,
    frequency: r.frequency,
    dayOfMonth: r.day_of_month,
    nextDueDate: r.next_due_date,
    lastLoggedDate: r.last_logged_date,
    active: r.active === 1,
    countsNextMonth: r.counts_next_month === 1,
    isDue: r.active === 1 && r.next_due_date <= today,
  };
}

recurringRoutes.get("/", async (c) => {
  const today = todayISO();
  const rows = await c.env.DB.prepare(
    `SELECT r.id, r.title, r.type, r.amount_paise, r.category_id,
            c.name AS category_name, c.color AS category_color, c.icon AS category_icon,
            r.payment_method, r.note, r.frequency, r.day_of_month,
            r.next_due_date, r.last_logged_date, r.active, r.counts_next_month
     FROM recurring_rules r
     JOIN categories c ON c.id = r.category_id
     ORDER BY r.active DESC, r.next_due_date ASC, r.title ASC`,
  ).all<RecurringRow>();

  return c.json({ rules: rows.results.map((r) => mapRule(r, today)) });
});

recurringRoutes.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = recurringSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid recurring entry" }, 400);
  }

  const cat = await c.env.DB.prepare(
    "SELECT id, type FROM categories WHERE id = ?",
  )
    .bind(parsed.data.categoryId)
    .first<{ id: string; type: EntryType }>();

  if (!cat || cat.type !== parsed.data.type) {
    return c.json({ error: "Category does not match recurring entry type" }, 400);
  }

  const id = `rec_${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  const countsNextMonth = parsed.data.type === "income" && parsed.data.countsNextMonth ? 1 : 0;

  await c.env.DB.prepare(
    `INSERT INTO recurring_rules (
      id, title, type, amount_paise, category_id, payment_method, note,
      frequency, day_of_month, next_due_date, last_logged_date, active, counts_next_month, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      parsed.data.title,
      parsed.data.type,
      parsed.data.amountPaise,
      parsed.data.categoryId,
      parsed.data.paymentMethod ?? null,
      parsed.data.note.trim(),
      parsed.data.frequency,
      parsed.data.dayOfMonth,
      parsed.data.nextDueDate,
      parsed.data.active ? 1 : 0,
      countsNextMonth,
      now,
      now,
    )
    .run();

  return c.json({ id }, 201);
});

recurringRoutes.put("/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = recurringSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid recurring entry" }, 400);
  }

  const cat = await c.env.DB.prepare(
    "SELECT id, type FROM categories WHERE id = ?",
  )
    .bind(parsed.data.categoryId)
    .first<{ id: string; type: EntryType }>();

  if (!cat || cat.type !== parsed.data.type) {
    return c.json({ error: "Category does not match recurring entry type" }, 400);
  }

  const now = new Date().toISOString();
  const countsNextMonth = parsed.data.type === "income" && parsed.data.countsNextMonth ? 1 : 0;
  const result = await c.env.DB.prepare(
    `UPDATE recurring_rules
     SET title = ?, type = ?, amount_paise = ?, category_id = ?, payment_method = ?, note = ?,
         frequency = ?, day_of_month = ?, next_due_date = ?, active = ?, counts_next_month = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      parsed.data.title,
      parsed.data.type,
      parsed.data.amountPaise,
      parsed.data.categoryId,
      parsed.data.paymentMethod ?? null,
      parsed.data.note.trim(),
      parsed.data.frequency,
      parsed.data.dayOfMonth,
      parsed.data.nextDueDate,
      parsed.data.active ? 1 : 0,
      countsNextMonth,
      now,
      id,
    )
    .run();

  if (!result.meta.changes) {
    return c.json({ error: "Recurring rule not found" }, 404);
  }

  return c.json({ ok: true });
});

recurringRoutes.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const result = await c.env.DB.prepare("DELETE FROM recurring_rules WHERE id = ?")
    .bind(id)
    .run();
  if (!result.meta.changes) {
    return c.json({ error: "Recurring rule not found" }, 404);
  }
  return c.json({ ok: true });
});

recurringRoutes.post("/:id/log", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const parsed = logRecurringSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid payload" }, 400);
  }

  const rule = await c.env.DB.prepare(
    "SELECT * FROM recurring_rules WHERE id = ?",
  )
    .bind(id)
    .first<{
      id: string;
      title: string;
      type: EntryType;
      amount_paise: number;
      category_id: string;
      payment_method: PaymentMethod | null;
      note: string;
      frequency: RecurringFrequency;
      day_of_month: number;
      next_due_date: string;
      counts_next_month: number;
    }>();

  if (!rule) {
    return c.json({ error: "Recurring rule not found" }, 404);
  }

  const txId = `tx_${crypto.randomUUID()}`;
  const txDate = parsed.data.date ?? rule.next_due_date;
  const amountPaise = parsed.data.amountPaise ?? rule.amount_paise;
  const note = (parsed.data.note ?? (rule.note || rule.title)).trim();
  const nextDue = advanceRecurringDate(rule.next_due_date, rule.frequency, rule.day_of_month);
  const now = new Date().toISOString();

  const calMonth = txDate.slice(0, 7);
  const nextMonth = nextYearMonth(calMonth);
  let accountingMonth = calMonth;
  let startsCycle = 0;

  if (rule.type === "income" && rule.counts_next_month === 1) {
    accountingMonth = nextMonth;
    startsCycle = 1;
  } else {
    const anchor = await c.env.DB.prepare(
      `SELECT id FROM transactions
       WHERE starts_cycle = 1 AND accounting_month = ? AND date <= ?
       LIMIT 1`,
    )
      .bind(nextMonth, txDate)
      .first<{ id: string }>();
    if (anchor) {
      accountingMonth = nextMonth;
    }
  }

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO transactions (
        id, type, amount_paise, category_id, date, accounting_month, starts_cycle, note, payment_method, recurring_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      txId,
      rule.type,
      amountPaise,
      rule.category_id,
      txDate,
      accountingMonth,
      startsCycle,
      note,
      rule.payment_method,
      rule.id,
      now,
      now,
    ),
    c.env.DB.prepare(
      `UPDATE recurring_rules
       SET next_due_date = ?, last_logged_date = ?, updated_at = ?
       WHERE id = ?`,
    ).bind(nextDue, txDate, now, rule.id),
  ]);

  return c.json({ transactionId: txId, nextDueDate: nextDue }, 201);
});

recurringRoutes.post("/:id/skip", async (c) => {
  const id = c.req.param("id");
  const rule = await c.env.DB.prepare(
    "SELECT id, frequency, day_of_month, next_due_date FROM recurring_rules WHERE id = ?",
  )
    .bind(id)
    .first<{
      id: string;
      frequency: RecurringFrequency;
      day_of_month: number;
      next_due_date: string;
    }>();

  if (!rule) {
    return c.json({ error: "Recurring rule not found" }, 404);
  }

  const nextDue = advanceRecurringDate(rule.next_due_date, rule.frequency, rule.day_of_month);
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    "UPDATE recurring_rules SET next_due_date = ?, updated_at = ? WHERE id = ?",
  )
    .bind(nextDue, now, rule.id)
    .run();

  return c.json({ nextDueDate: nextDue });
});

export default recurringRoutes;
