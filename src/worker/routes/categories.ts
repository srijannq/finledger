import { Hono } from "hono";
import { z } from "zod";
import type { Category, EntryType } from "../../shared/types.ts";
import { requireAuth, type AppContext } from "../middleware.ts";

const categoryRoutes = new Hono<AppContext>();
categoryRoutes.use("*", requireAuth);

const createCategorySchema = z.object({
  name: z.string().trim().min(1, "Category name is required").max(40),
  type: z.enum(["income", "expense"]),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color must be a hex code"),
  icon: z.string().trim().min(1).max(40),
});

const updateCategorySchema = z.object({
  name: z.string().trim().min(1, "Category name is required").max(40),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color must be a hex code"),
  icon: z.string().trim().min(1).max(40),
});

categoryRoutes.get("/", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT c.id, c.name, c.type, c.color, c.icon, c.sort_order,
            COUNT(t.id) AS tx_count
     FROM categories c
     LEFT JOIN transactions t ON t.category_id = c.id
     GROUP BY c.id
     ORDER BY c.type ASC, c.sort_order ASC, c.name ASC`,
  ).all<{
    id: string;
    name: string;
    type: EntryType;
    color: string;
    icon: string;
    sort_order: number;
    tx_count: number;
  }>();

  const categories: Category[] = rows.results.map((r) => ({
    id: r.id,
    name: r.name,
    type: r.type,
    color: r.color,
    icon: r.icon,
    sortOrder: r.sort_order,
    transactionCount: r.tx_count,
  }));

  return c.json({ categories });
});

categoryRoutes.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createCategorySchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid category" }, 400);
  }

  const duplicate = await c.env.DB.prepare(
    "SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND type = ?",
  )
    .bind(parsed.data.name, parsed.data.type)
    .first<{ id: string }>();

  if (duplicate) {
    return c.json({ error: "A category with that name already exists" }, 409);
  }

  const maxSort = await c.env.DB.prepare(
    "SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM categories WHERE type = ?",
  )
    .bind(parsed.data.type)
    .first<{ max_order: number }>();

  const id = `cat_${crypto.randomUUID()}`;
  const sortOrder = (maxSort?.max_order ?? 0) + 1;
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO categories (id, name, type, color, icon, sort_order, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, parsed.data.name, parsed.data.type, parsed.data.color, parsed.data.icon, sortOrder, now)
    .run();

  const category: Category = {
    id,
    name: parsed.data.name,
    type: parsed.data.type,
    color: parsed.data.color,
    icon: parsed.data.icon,
    sortOrder,
    transactionCount: 0,
  };

  return c.json({ category }, 201);
});

categoryRoutes.put("/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = updateCategorySchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid category" }, 400);
  }

  const existing = await c.env.DB.prepare(
    "SELECT id, type, sort_order FROM categories WHERE id = ?",
  )
    .bind(id)
    .first<{ id: string; type: EntryType; sort_order: number }>();

  if (!existing) {
    return c.json({ error: "Category not found" }, 404);
  }

  const duplicate = await c.env.DB.prepare(
    "SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND type = ? AND id != ?",
  )
    .bind(parsed.data.name, existing.type, id)
    .first<{ id: string }>();

  if (duplicate) {
    return c.json({ error: "Another category already uses this name" }, 409);
  }

  await c.env.DB.prepare(
    "UPDATE categories SET name = ?, color = ?, icon = ? WHERE id = ?",
  )
    .bind(parsed.data.name, parsed.data.color, parsed.data.icon, id)
    .run();

  return c.json({
    category: {
      id,
      name: parsed.data.name,
      type: existing.type,
      color: parsed.data.color,
      icon: parsed.data.icon,
      sortOrder: existing.sort_order,
    },
  });
});

categoryRoutes.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const reassignTo = c.req.query("reassignTo");

  const existing = await c.env.DB.prepare(
    "SELECT id, type FROM categories WHERE id = ?",
  )
    .bind(id)
    .first<{ id: string; type: EntryType }>();

  if (!existing) {
    return c.json({ error: "Category not found" }, 404);
  }

  const [txCount, recCount] = await Promise.all([
    c.env.DB.prepare("SELECT COUNT(*) AS cnt FROM transactions WHERE category_id = ?")
      .bind(id)
      .first<{ cnt: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS cnt FROM recurring_rules WHERE category_id = ?")
      .bind(id)
      .first<{ cnt: number }>(),
  ]);

  const inUse = (txCount?.cnt ?? 0) > 0 || (recCount?.cnt ?? 0) > 0;
  if (inUse) {
    if (!reassignTo || reassignTo === id) {
      return c.json(
        {
          error: "Category has existing entries. Select another category to reassign them first.",
          requiresReassign: true,
          transactionCount: txCount?.cnt ?? 0,
          recurringCount: recCount?.cnt ?? 0,
        },
        409,
      );
    }

    const target = await c.env.DB.prepare(
      "SELECT id, type FROM categories WHERE id = ?",
    )
      .bind(reassignTo)
      .first<{ id: string; type: EntryType }>();

    if (!target || target.type !== existing.type) {
      return c.json({ error: "Target category must match the same type" }, 400);
    }

    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE transactions SET category_id = ? WHERE category_id = ?").bind(
        reassignTo,
        id,
      ),
      c.env.DB.prepare("UPDATE recurring_rules SET category_id = ? WHERE category_id = ?").bind(
        reassignTo,
        id,
      ),
      c.env.DB.prepare("DELETE FROM budgets WHERE category_id = ?").bind(id),
      c.env.DB.prepare("DELETE FROM categories WHERE id = ?").bind(id),
    ]);

    return c.json({ ok: true });
  }

  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM budgets WHERE category_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM categories WHERE id = ?").bind(id),
  ]);

  return c.json({ ok: true });
});

export default categoryRoutes;
