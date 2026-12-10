import { Hono } from "hono";
import { z } from "zod";
import type {
  CycleAnchor,
  EntryType,
  PaymentMethod,
  Transaction,
} from "../../shared/types.ts";
import { requireAuth, type AppContext } from "../middleware.ts";

const transactionRoutes = new Hono<AppContext>();
transactionRoutes.use("*", requireAuth);

const paymentMethods = ["UPI", "Card", "Bank", "Cash"] as const;

const createTxSchema = z.object({
  type: z.enum(["income", "expense"]),
  amountPaise: z.number().int().positive("Amount must be greater than zero").max(1_000_000_000_00),
  categoryId: z.string().min(1, "Category is required"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  accountingMonth: z.string().regex(/^\d{4}-\d{2}$/, "Accounting month must be YYYY-MM").optional(),
  startsCycle: z.boolean().optional().default(false),
  note: z.string().max(300).optional().default(""),
  paymentMethod: z.enum(paymentMethods).nullable().optional().default(null),
});

const updateTxSchema = createTxSchema;

const importRowSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  accountingMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  type: z.enum(["income", "expense"]),
  category: z.string().min(1).max(60),
  amountPaise: z.number().int().positive().max(1_000_000_000_00),
  paymentMethod: z.enum(paymentMethods).nullable().optional().default(null),
  note: z.string().max(300).optional().default(""),
});

const importSchema = z.object({
  rows: z.array(importRowSchema).min(1).max(1000),
});

interface TxJoinedRow {
  id: string;
  type: EntryType;
  amount_paise: number;
  category_id: string;
  category_name: string;
  category_color: string;
  category_icon: string;
  date: string;
  accounting_month: string;
  starts_cycle: number;
  note: string;
  payment_method: PaymentMethod | null;
  recurring_id: string | null;
  created_at: string;
  updated_at: string;
}

function mapTx(r: TxJoinedRow): Transaction {
  return {
    id: r.id,
    type: r.type,
    amountPaise: r.amount_paise,
    categoryId: r.category_id,
    categoryName: r.category_name,
    categoryColor: r.category_color,
    categoryIcon: r.category_icon,
    date: r.date,
    accountingMonth: r.accounting_month || r.date.slice(0, 7),
    startsCycle: r.starts_cycle === 1,
    note: r.note,
    paymentMethod: r.payment_method,
    recurringId: r.recurring_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function escapeCsvCell(value: string): string {
  // Neutralize spreadsheet formula injection while staying RFC-4180 compliant
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

transactionRoutes.get("/cycle-anchors", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT id, date, accounting_month, created_at
     FROM transactions
     WHERE starts_cycle = 1
     ORDER BY date DESC, created_at DESC
     LIMIT 36`,
  ).all<{
    id: string;
    date: string;
    accounting_month: string;
    created_at: string;
  }>();

  const anchors: CycleAnchor[] = rows.results.map((r) => ({
    id: r.id,
    date: r.date,
    accountingMonth: r.accounting_month,
    createdAt: r.created_at,
  }));

  return c.json({ anchors });
});

transactionRoutes.get("/", async (c) => {
  const startDate = c.req.query("startDate");
  const endDate = c.req.query("endDate");
  const accountingMonth = c.req.query("accountingMonth");
  const type = c.req.query("type");
  const categoryId = c.req.query("categoryId");
  const paymentMethod = c.req.query("paymentMethod");
  const search = c.req.query("search")?.trim();
  const limit = Math.min(500, Math.max(1, Number(c.req.query("limit")) || 200));
  const offset = Math.max(0, Number(c.req.query("offset")) || 0);

  const conditions: string[] = [];
  const bindings: unknown[] = [];

  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    conditions.push("t.date >= ?");
    bindings.push(startDate);
  }
  if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    conditions.push("t.date <= ?");
    bindings.push(endDate);
  }
  if (accountingMonth && /^\d{4}-\d{2}$/.test(accountingMonth)) {
    conditions.push("t.accounting_month = ?");
    bindings.push(accountingMonth);
  }
  if (type === "income" || type === "expense") {
    conditions.push("t.type = ?");
    bindings.push(type);
  }
  if (categoryId) {
    conditions.push("t.category_id = ?");
    bindings.push(categoryId);
  }
  if (paymentMethod === "UPI" || paymentMethod === "Card" || paymentMethod === "Bank" || paymentMethod === "Cash") {
    conditions.push("t.payment_method = ?");
    bindings.push(paymentMethod);
  }
  if (search) {
    conditions.push("(LOWER(t.note) LIKE ? OR LOWER(c.name) LIKE ?)");
    const like = `%${search.toLowerCase()}%`;
    bindings.push(like, like);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const [rowsRes, countRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT t.id, t.type, t.amount_paise, t.category_id,
              c.name AS category_name, c.color AS category_color, c.icon AS category_icon,
              t.date, t.accounting_month, t.starts_cycle, t.note, t.payment_method, t.recurring_id, t.created_at, t.updated_at
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       ${whereSql}
       ORDER BY t.date DESC, t.created_at DESC
       LIMIT ? OFFSET ?`,
    )
      .bind(...bindings, limit, offset)
      .all<TxJoinedRow>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       ${whereSql}`,
    )
      .bind(...bindings)
      .first<{ total: number }>(),
  ]);

  return c.json({
    transactions: rowsRes.results.map(mapTx),
    totalCount: countRes?.total ?? 0,
  });
});

transactionRoutes.get("/export", async (c) => {
  const startDate = c.req.query("startDate");
  const endDate = c.req.query("endDate");
  const conditions: string[] = [];
  const bindings: unknown[] = [];

  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    conditions.push("t.date >= ?");
    bindings.push(startDate);
  }
  if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    conditions.push("t.date <= ?");
    bindings.push(endDate);
  }
  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const rows = await c.env.DB.prepare(
    `SELECT t.date, t.accounting_month, t.type, c.name AS category_name, t.amount_paise, t.payment_method, t.note
     FROM transactions t
     JOIN categories c ON c.id = t.category_id
     ${whereSql}
     ORDER BY t.date DESC, t.created_at DESC`,
  )
    .bind(...bindings)
    .all<{
      date: string;
      accounting_month: string;
      type: EntryType;
      category_name: string;
      amount_paise: number;
      payment_method: string | null;
      note: string;
    }>();

  const header = "date,accounting_month,type,category,amount_inr,payment_method,note";
  const lines = rows.results.map((r) => {
    const amountInr = (r.amount_paise / 100).toFixed(r.amount_paise % 100 === 0 ? 0 : 2);
    return [
      escapeCsvCell(r.date),
      escapeCsvCell(r.accounting_month || r.date.slice(0, 7)),
      escapeCsvCell(r.type),
      escapeCsvCell(r.category_name),
      amountInr,
      escapeCsvCell(r.payment_method ?? ""),
      escapeCsvCell(r.note),
    ].join(",");
  });

  const csv = [header, ...lines].join("\r\n");
  const dateStamp = new Date().toISOString().slice(0, 10);

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="finledger-transactions-${dateStamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});

transactionRoutes.post("/import", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = importSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid CSV payload" }, 400);
  }

  const existingCats = await c.env.DB.prepare(
    "SELECT id, name, type FROM categories",
  ).all<{ id: string; name: string; type: EntryType }>();

  const catLookup = new Map<string, string>();
  for (const cat of existingCats.results) {
    catLookup.set(`${cat.type}:${cat.name.trim().toLowerCase()}`, cat.id);
  }

  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  let createdCategories = 0;

  for (const row of parsed.data.rows) {
    const key = `${row.type}:${row.category.trim().toLowerCase()}`;
    let categoryId = catLookup.get(key);
    if (!categoryId) {
      categoryId = `cat_${crypto.randomUUID()}`;
      const color = row.type === "income" ? "#10B981" : "#64748B";
      const icon = row.type === "income" ? "PlusCircle" : "Tag";
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO categories (id, name, type, color, icon, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, 99, ?)`,
        ).bind(categoryId, row.category.trim(), row.type, color, icon, now),
      );
      catLookup.set(key, categoryId);
      createdCategories++;
    }

    const txId = `tx_${crypto.randomUUID()}`;
    const accountingMonth = row.accountingMonth ?? row.date.slice(0, 7);
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO transactions (
          id, type, amount_paise, category_id, date, accounting_month, starts_cycle, note, payment_method, recurring_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, ?, ?)`,
      ).bind(
        txId,
        row.type,
        row.amountPaise,
        categoryId,
        row.date,
        accountingMonth,
        row.note.trim(),
        row.paymentMethod ?? null,
        now,
        now,
      ),
    );
  }

  // D1 batch executes atomically; chunk by 100 statements if large
  for (let i = 0; i < statements.length; i += 100) {
    await c.env.DB.batch(statements.slice(i, i + 100));
  }

  return c.json(
    { importedCount: parsed.data.rows.length, createdCategories },
    201,
  );
});

transactionRoutes.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createTxSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid transaction" }, 400);
  }

  const cat = await c.env.DB.prepare(
    "SELECT id, type, name, color, icon FROM categories WHERE id = ?",
  )
    .bind(parsed.data.categoryId)
    .first<{ id: string; type: EntryType; name: string; color: string; icon: string }>();

  if (!cat) {
    return c.json({ error: "Selected category does not exist" }, 400);
  }
  if (cat.type !== parsed.data.type) {
    return c.json({ error: "Category type does not match transaction type" }, 400);
  }

  const id = `tx_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const accountingMonth = parsed.data.accountingMonth ?? parsed.data.date.slice(0, 7);
  const startsCycle = parsed.data.type === "income" && parsed.data.startsCycle ? 1 : 0;

  await c.env.DB.prepare(
    `INSERT INTO transactions (
      id, type, amount_paise, category_id, date, accounting_month, starts_cycle, note, payment_method, recurring_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
  )
    .bind(
      id,
      parsed.data.type,
      parsed.data.amountPaise,
      parsed.data.categoryId,
      parsed.data.date,
      accountingMonth,
      startsCycle,
      parsed.data.note.trim(),
      parsed.data.paymentMethod ?? null,
      now,
      now,
    )
    .run();

  const created: Transaction = {
    id,
    type: parsed.data.type,
    amountPaise: parsed.data.amountPaise,
    categoryId: cat.id,
    categoryName: cat.name,
    categoryColor: cat.color,
    categoryIcon: cat.icon,
    date: parsed.data.date,
    accountingMonth,
    startsCycle: startsCycle === 1,
    note: parsed.data.note.trim(),
    paymentMethod: parsed.data.paymentMethod ?? null,
    recurringId: null,
    createdAt: now,
    updatedAt: now,
  };

  return c.json({ transaction: created }, 201);
});

transactionRoutes.put("/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = updateTxSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid transaction" }, 400);
  }

  const existing = await c.env.DB.prepare(
    "SELECT id, recurring_id, created_at FROM transactions WHERE id = ?",
  )
    .bind(id)
    .first<{ id: string; recurring_id: string | null; created_at: string }>();

  if (!existing) {
    return c.json({ error: "Transaction not found" }, 404);
  }

  const cat = await c.env.DB.prepare(
    "SELECT id, type, name, color, icon FROM categories WHERE id = ?",
  )
    .bind(parsed.data.categoryId)
    .first<{ id: string; type: EntryType; name: string; color: string; icon: string }>();

  if (!cat || cat.type !== parsed.data.type) {
    return c.json({ error: "Invalid category for transaction type" }, 400);
  }

  const now = new Date().toISOString();
  const accountingMonth = parsed.data.accountingMonth ?? parsed.data.date.slice(0, 7);
  const startsCycle = parsed.data.type === "income" && parsed.data.startsCycle ? 1 : 0;

  await c.env.DB.prepare(
    `UPDATE transactions
     SET type = ?, amount_paise = ?, category_id = ?, date = ?, accounting_month = ?, starts_cycle = ?, note = ?, payment_method = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      parsed.data.type,
      parsed.data.amountPaise,
      parsed.data.categoryId,
      parsed.data.date,
      accountingMonth,
      startsCycle,
      parsed.data.note.trim(),
      parsed.data.paymentMethod ?? null,
      now,
      id,
    )
    .run();

  const updated: Transaction = {
    id,
    type: parsed.data.type,
    amountPaise: parsed.data.amountPaise,
    categoryId: cat.id,
    categoryName: cat.name,
    categoryColor: cat.color,
    categoryIcon: cat.icon,
    date: parsed.data.date,
    accountingMonth,
    startsCycle: startsCycle === 1,
    note: parsed.data.note.trim(),
    paymentMethod: parsed.data.paymentMethod ?? null,
    recurringId: existing.recurring_id,
    createdAt: existing.created_at,
    updatedAt: now,
  };

  return c.json({ transaction: updated });
});

transactionRoutes.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const result = await c.env.DB.prepare("DELETE FROM transactions WHERE id = ?")
    .bind(id)
    .run();
  if (!result.meta.changes) {
    return c.json({ error: "Transaction not found" }, 404);
  }
  return c.json({ ok: true });
});

export default transactionRoutes;
