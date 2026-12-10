import { Hono } from "hono";
import { formatShortDate } from "../../shared/format.ts";
import {
  buildDailyBucketsWithRollover,
  getActiveCycleMonth,
  getFiscalQuarterForMonth,
  getFiscalYearForDate,
  getMonthLabel,
  getPeriodMonths,
  parseYearMonth,
  resolvePeriod,
  stepPeriod,
  toYearMonth,
  todayISO,
} from "../../shared/periods.ts";
import type {
  AnalyticsBucket,
  AnalyticsResponse,
  CategoryBreakdownItem,
  FiscalYearMode,
  PaymentMethod,
  PaymentMethodBreakdownItem,
  PeriodType,
  Transaction,
} from "../../shared/types.ts";
import { requireAuth, type AppContext } from "../middleware.ts";

const analyticsRoutes = new Hono<AppContext>();
analyticsRoutes.use("*", requireAuth);

interface SummaryRow {
  type: "income" | "expense";
  total: number;
}

interface BucketRow {
  bucket_key: string;
  type: "income" | "expense";
  total: number;
}

interface CategoryRow {
  category_id: string;
  name: string;
  color: string;
  icon: string;
  type: "income" | "expense";
  total: number;
  tx_count: number;
}

interface PaymentRow {
  method: string | null;
  total: number;
  tx_count: number;
}

interface TxRow {
  id: string;
  type: "income" | "expense";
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

function calcDeltaPct(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Number((((current - previous) / Math.abs(previous)) * 100).toFixed(1));
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => "?").join(", ");
}

analyticsRoutes.get("/", async (c) => {
  const authConfig = c.get("authConfig");

  const periodParam = c.req.query("period");
  const period: PeriodType =
    periodParam === "quarterly" || periodParam === "yearly" ? periodParam : "monthly";

  const modeParam = c.req.query("mode");
  const mode: FiscalYearMode =
    modeParam === "calendar" || modeParam === "india_fy"
      ? modeParam
      : authConfig.fiscal_year_mode;

  const today = todayISO();
  const anchorsRes = await c.env.DB.prepare(
    `SELECT date, accounting_month AS accountingMonth
     FROM transactions
     WHERE starts_cycle = 1
     ORDER BY date DESC, created_at DESC
     LIMIT 24`,
  ).all<{ date: string; accountingMonth: string }>();

  const activeCycle = getActiveCycleMonth(anchorsRes.results, today);
  const activeYmParts = parseYearMonth(activeCycle.accountingMonth);

  const defaultYear =
    period === "monthly"
      ? activeYmParts.year
      : getFiscalYearForDate(activeYmParts.year, activeYmParts.month, mode);

  const year = Math.min(2100, Math.max(2000, Number(c.req.query("year")) || defaultYear));
  const month = Math.min(12, Math.max(1, Number(c.req.query("month")) || activeYmParts.month));
  const quarter = Math.min(
    4,
    Math.max(
      1,
      Number(c.req.query("quarter")) ||
        getFiscalQuarterForMonth(activeYmParts.month, mode),
    ),
  );

  const currentSpec = resolvePeriod({ period, year, month, quarter, mode });
  const prevInput = stepPeriod({ period, year, month, quarter, mode }, -1);
  const prevSpec = resolvePeriod({
    period,
    year: prevInput.year,
    month: prevInput.month,
    quarter: prevInput.quarter,
    mode,
  });

  const curMonths = getPeriodMonths(currentSpec);
  const prevMonths = getPeriodMonths(prevSpec);
  const curPlaceholders = placeholders(curMonths.length);
  const prevPlaceholders = placeholders(prevMonths.length);

  const bucketExpr = period === "monthly" ? "date" : "accounting_month";

  const budgetYear = period === "monthly" ? year : activeYmParts.year;
  const budgetMonth = period === "monthly" ? month : activeYmParts.month;
  const budgetYm = toYearMonth(budgetYear, budgetMonth);
  const currentMonthYm = toYearMonth(year, month);

  const statements = [
    c.env.DB.prepare(
      `SELECT type, COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE accounting_month IN (${curPlaceholders})
       GROUP BY type`,
    ).bind(...curMonths),
    c.env.DB.prepare(
      `SELECT type, COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE accounting_month IN (${prevPlaceholders})
       GROUP BY type`,
    ).bind(...prevMonths),
    c.env.DB.prepare(
      `SELECT ${bucketExpr} AS bucket_key, type, COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE accounting_month IN (${curPlaceholders})
       GROUP BY bucket_key, type`,
    ).bind(...curMonths),
    c.env.DB.prepare(
      `SELECT t.category_id, c.name, c.color, c.icon, t.type,
              COALESCE(SUM(t.amount_paise), 0) AS total,
              COUNT(*) AS tx_count
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       WHERE t.accounting_month IN (${curPlaceholders})
       GROUP BY t.category_id, t.type
       ORDER BY total DESC`,
    ).bind(...curMonths),
    c.env.DB.prepare(
      `SELECT payment_method AS method,
              COALESCE(SUM(amount_paise), 0) AS total,
              COUNT(*) AS tx_count
       FROM transactions
       WHERE accounting_month IN (${curPlaceholders}) AND type = 'expense'
       GROUP BY payment_method
       ORDER BY total DESC`,
    ).bind(...curMonths),
    c.env.DB.prepare(
      `SELECT t.id, t.type, t.amount_paise, t.category_id,
              c.name AS category_name, c.color AS category_color, c.icon AS category_icon,
              t.date, t.accounting_month, t.starts_cycle, t.note, t.payment_method, t.recurring_id, t.created_at, t.updated_at
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       WHERE t.accounting_month IN (${curPlaceholders})
       ORDER BY t.date DESC, t.created_at DESC
       LIMIT 6`,
    ).bind(...curMonths),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM recurring_rules WHERE active = 1 AND next_due_date <= ?`,
    ).bind(today),
    c.env.DB.prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE type = 'expense' AND accounting_month = ?`,
    ).bind(budgetYm),
    c.env.DB.prepare(
      `SELECT b.monthly_limit_paise,
              COALESCE((
                SELECT SUM(t.amount_paise)
                FROM transactions t
                WHERE t.category_id = b.category_id
                  AND t.type = 'expense'
                  AND t.accounting_month = ?
              ), 0) AS spent_paise
       FROM budgets b`,
    ).bind(budgetYm),
  ];

  if (period === "monthly") {
    statements.push(
      c.env.DB.prepare(
        `SELECT MIN(date) AS min_date FROM transactions WHERE accounting_month = ?`,
      ).bind(currentMonthYm),
    );
  }

  const batchResults = await c.env.DB.batch(statements);

  const curSummaryResults = (batchResults[0]?.results ?? []) as SummaryRow[];
  const prevSummaryResults = (batchResults[1]?.results ?? []) as SummaryRow[];
  const bucketResults = (batchResults[2]?.results ?? []) as BucketRow[];
  const categoryResults = (batchResults[3]?.results ?? []) as CategoryRow[];
  const paymentResults = (batchResults[4]?.results ?? []) as PaymentRow[];
  const recentResults = (batchResults[5]?.results ?? []) as TxRow[];
  const dueRecurringRes = (batchResults[6]?.results?.[0] ?? null) as { cnt: number } | null;
  const budgetSpendRes = (batchResults[7]?.results?.[0] ?? null) as { total: number } | null;
  const budgetItemResults = (batchResults[8]?.results ?? []) as Array<{
    monthly_limit_paise: number;
    spent_paise: number;
  }>;
  const minMonthDateRow =
    period === "monthly"
      ? ((batchResults[9]?.results?.[0] ?? null) as { min_date: string | null } | null)
      : null;

  let incomePaise = 0;
  let expensePaise = 0;
  for (const row of curSummaryResults) {
    if (row.type === "income") incomePaise = row.total;
    if (row.type === "expense") expensePaise = row.total;
  }

  let prevIncomePaise = 0;
  let prevExpensePaise = 0;
  for (const row of prevSummaryResults) {
    if (row.type === "income") prevIncomePaise = row.total;
    if (row.type === "expense") prevExpensePaise = row.total;
  }

  const netPaise = incomePaise - expensePaise;
  const prevNetPaise = prevIncomePaise - prevExpensePaise;
  const savingsRate =
    incomePaise > 0 ? Number(((netPaise / incomePaise) * 100).toFixed(1)) : 0;
  const prevSavingsRate =
    prevIncomePaise > 0
      ? Number(((prevNetPaise / prevIncomePaise) * 100).toFixed(1))
      : 0;

  const bucketLookup = new Map<string, { income: number; expense: number }>();
  for (const row of bucketResults) {
    const entry = bucketLookup.get(row.bucket_key) ?? { income: 0, expense: 0 };
    if (row.type === "income") entry.income = row.total;
    if (row.type === "expense") entry.expense = row.total;
    bucketLookup.set(row.bucket_key, entry);
  }

  const bucketSpecs =
    period === "monthly"
      ? buildDailyBucketsWithRollover(
          year,
          month,
          minMonthDateRow?.min_date ?? null,
        )
      : currentSpec.buckets;

  const buckets: AnalyticsBucket[] = bucketSpecs.map((b) => {
    const agg = bucketLookup.get(b.key) ?? { income: 0, expense: 0 };
    return {
      key: b.key,
      label: b.label,
      shortLabel: b.shortLabel,
      startDate: b.startDate,
      endDate: b.endDate,
      incomePaise: agg.income,
      expensePaise: agg.expense,
      netPaise: agg.income - agg.expense,
      drillYear: b.drillYear,
      drillMonth: b.drillMonth,
    };
  });

  const expenseCategories: CategoryBreakdownItem[] = [];
  const incomeCategories: CategoryBreakdownItem[] = [];
  for (const row of categoryResults) {
    if (row.type === "expense") {
      expenseCategories.push({
        categoryId: row.category_id,
        name: row.name,
        color: row.color,
        icon: row.icon,
        totalPaise: row.total,
        percentage:
          expensePaise > 0 ? Number(((row.total / expensePaise) * 100).toFixed(1)) : 0,
        transactionCount: row.tx_count,
      });
    } else {
      incomeCategories.push({
        categoryId: row.category_id,
        name: row.name,
        color: row.color,
        icon: row.icon,
        totalPaise: row.total,
        percentage:
          incomePaise > 0 ? Number(((row.total / incomePaise) * 100).toFixed(1)) : 0,
        transactionCount: row.tx_count,
      });
    }
  }

  const paymentMethods: PaymentMethodBreakdownItem[] = paymentResults.map((row) => ({
    method: (row.method as PaymentMethod | null) ?? "Unspecified",
    totalPaise: row.total,
    percentage:
      expensePaise > 0 ? Number(((row.total / expensePaise) * 100).toFixed(1)) : 0,
    transactionCount: row.tx_count,
  }));

  const recentTransactions: Transaction[] = recentResults.map((r) => ({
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
  }));

  let cycleNote: string | null = null;
  if (period === "monthly") {
    const matchingAnchor = anchorsRes.results.find(
      (a) => a.accountingMonth === currentMonthYm && a.date < currentSpec.startDate,
    );
    if (matchingAnchor) {
      cycleNote = `Pay cycle from ${formatShortDate(matchingAnchor.date)}`;
    } else if (minMonthDateRow?.min_date && minMonthDateRow.min_date < currentSpec.startDate) {
      cycleNote = `Includes rollover from ${formatShortDate(minMonthDateRow.min_date)}`;
    }
  }

  const overallLimitPaise = authConfig.overall_monthly_budget_paise;
  const overallSpentPaise = budgetSpendRes?.total ?? 0;
  let overLimitCount = 0;
  let warningCount = 0;
  for (const b of budgetItemResults) {
    const pct = (b.spent_paise / b.monthly_limit_paise) * 100;
    if (pct >= 100) overLimitCount++;
    else if (pct >= 80) warningCount++;
  }

  const payload: AnalyticsResponse = {
    period,
    mode,
    label: currentSpec.label,
    previousLabel: prevSpec.label,
    startDate: currentSpec.startDate,
    endDate: currentSpec.endDate,
    previousStartDate: prevSpec.startDate,
    previousEndDate: prevSpec.endDate,
    totals: {
      incomePaise,
      expensePaise,
      netPaise,
      savingsRate,
      incomeDeltaPct: calcDeltaPct(incomePaise, prevIncomePaise),
      expenseDeltaPct: calcDeltaPct(expensePaise, prevExpensePaise),
      netDeltaPct: calcDeltaPct(netPaise, prevNetPaise),
      savingsRateDeltaPts:
        prevIncomePaise > 0 ? Number((savingsRate - prevSavingsRate).toFixed(1)) : null,
    },
    previousTotals: {
      incomePaise: prevIncomePaise,
      expensePaise: prevExpensePaise,
      netPaise: prevNetPaise,
      savingsRate: prevSavingsRate,
    },
    buckets,
    expenseCategories,
    incomeCategories,
    paymentMethods,
    recentTransactions,
    dueRecurringCount: dueRecurringRes?.cnt ?? 0,
    activeCycleMonth: activeCycle.accountingMonth,
    cycleNote,
    monthlyBudgetSummary: {
      monthLabel: getMonthLabel(budgetYear, budgetMonth),
      overallLimitPaise,
      overallSpentPaise,
      percentUsed:
        overallLimitPaise > 0
          ? Number(((overallSpentPaise / overallLimitPaise) * 100).toFixed(1))
          : 0,
      overLimitCount,
      warningCount,
    },
  };

  return c.json(payload);
});

export default analyticsRoutes;
