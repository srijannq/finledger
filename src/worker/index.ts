import { Hono } from "hono";
import {
  requireSameOrigin,
  securityHeaders,
  type AppContext,
} from "./middleware.ts";
import authRoutes from "./routes/auth.ts";
import analyticsRoutes from "./routes/analytics.ts";
import transactionRoutes from "./routes/transactions.ts";
import categoryRoutes from "./routes/categories.ts";
import budgetRoutes from "./routes/budgets.ts";
import recurringRoutes from "./routes/recurring.ts";
import settingsRoutes from "./routes/settings.ts";
import scanRoutes from "./routes/scan.ts";

const app = new Hono<AppContext>();

app.use("/api/*", securityHeaders, requireSameOrigin);

app.route("/api/auth", authRoutes);
app.route("/api/analytics", analyticsRoutes);
app.route("/api/transactions", transactionRoutes);
app.route("/api/categories", categoryRoutes);
app.route("/api/budgets", budgetRoutes);
app.route("/api/recurring", recurringRoutes);
app.route("/api/settings", settingsRoutes);
app.route("/api/scan", scanRoutes);

app.get("/api/health", (c) => c.json({ ok: true }));

app.onError((err, c) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(
    JSON.stringify({
      message: "unhandled api error",
      error: message,
      path: new URL(c.req.url).pathname,
      method: c.req.method,
    }),
  );
  return c.json({ error: "Internal server error" }, 500);
});

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>;
