import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Repeat,
} from "lucide-react";
import { formatINR, formatShortDate } from "../../shared/format.ts";
import { formatYearMonthLabel, resolvePeriod } from "../../shared/periods.ts";
import type {
  AnalyticsResponse,
  FiscalYearMode,
  PeriodType,
  Transaction,
} from "../../shared/types.ts";
import { CashflowChart } from "../components/CashflowChart.tsx";
import { CategoryBreakdown } from "../components/CategoryBreakdown.tsx";
import { CategoryIcon } from "../lib/icons.tsx";

interface OverviewPageProps {
  data: AnalyticsResponse | null;
  loading: boolean;
  period: PeriodType;
  year: number;
  month: number;
  quarter: number;
  mode: FiscalYearMode;
  onChangePeriod: (p: PeriodType) => void;
  onStepPeriod: (delta: number) => void;
  onResetCurrent: () => void;
  onDrillToMonth: (year: number, month: number) => void;
  onEditTransaction: (tx: Transaction) => void;
  onAddEntry: () => void;
  onGoTransactions: () => void;
  onGoBudgets: () => void;
  onGoRecurring: () => void;
}

function DeltaText({
  deltaPct,
  previousLabel,
  invertPolarity = false,
}: {
  deltaPct: number | null;
  previousLabel: string;
  invertPolarity?: boolean;
}) {
  if (deltaPct === null) {
    return (
      <p className="mt-1.5 text-[13px] text-[#737F91]">
        No data in {previousLabel}
      </p>
    );
  }
  const isPositive = deltaPct > 0;
  const isZero = deltaPct === 0;
  const good = invertPolarity ? !isPositive : isPositive;
  const color = isZero
    ? "text-[#9BA5B4]"
    : good
      ? "text-[#10B981]"
      : "text-[#F43F5E]";
  const sign = isPositive ? "+" : "";

  return (
    <p className="mt-1.5 text-[13px] tabular-nums">
      <span className={`font-medium ${color}`}>
        {sign}
        {deltaPct.toFixed(1)}%
      </span>{" "}
      <span className="text-[#737F91]">vs {previousLabel}</span>
    </p>
  );
}

export function OverviewPage({
  data,
  loading,
  period,
  year,
  month,
  quarter,
  mode,
  onChangePeriod,
  onStepPeriod,
  onResetCurrent,
  onDrillToMonth,
  onEditTransaction,
  onAddEntry,
  onGoTransactions,
  onGoBudgets,
  onGoRecurring,
}: OverviewPageProps) {
  const isBusy = loading || !data;
  const expectedLabel = resolvePeriod({ period, year, month, quarter, mode }).label;
  const dataKey = data
    ? `${data.period}-${data.mode}-${data.startDate}-${data.endDate}-${data.totals.incomePaise}-${data.totals.expensePaise}`
    : "empty";

  const budgetSummary = data?.monthlyBudgetSummary;
  const budgetPct = budgetSummary?.percentUsed ?? 0;
  const budgetBarColor =
    budgetPct >= 100
      ? "#F43F5E"
      : budgetPct >= 80
        ? "#F59E0B"
        : "#10B981";

  return (
    <div className="space-y-6">
      {/* Opening Workspace Header + Period Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F6F8]">
            {isBusy ? expectedLabel : data.label}
          </h1>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-[#9BA5B4] mt-1">
            <span>
              {mode === "india_fy" ? "Indian financial year (Apr to Mar)" : "Calendar year (Jan to Dec)"}
              {!isBusy && data.cycleNote ? ` · ${data.cycleNote}` : ""}
            </span>
            {loading && (
              <span
                className="inline-flex items-center gap-1.5 text-[#10B981]"
                aria-live="polite"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Loading from database</span>
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Segmented Period Switcher */}
          <div
            role="tablist"
            aria-label="Timeframe"
            className="inline-flex rounded-xl bg-[#0F1217] p-1 border border-white/[0.08]"
          >
            {(["monthly", "quarterly", "yearly"] as const).map((p) => {
              const active = period === p;
              return (
                <button
                  key={p}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => onChangePeriod(p)}
                  className={`btn-transition active:scale-[0.97] px-3.5 py-1.5 rounded-lg text-[13px] font-medium capitalize cursor-pointer ${
                    active
                      ? "bg-[#161B22] text-[#F4F6F8]"
                      : "text-[#9BA5B4] hover:text-[#F4F6F8]"
                  }`}
                >
                  {p}
                </button>
              );
            })}
          </div>

          {/* Period Stepper */}
          <div className="inline-flex items-center rounded-xl bg-[#0F1217] border border-white/[0.08] p-1">
            <button
              type="button"
              onClick={() => onStepPeriod(-1)}
              aria-label="Previous period"
              className="btn-transition active:scale-[0.97] p-1.5 rounded-lg text-[#9BA5B4] hover:text-[#F4F6F8] hover:bg-[#161B22] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onResetCurrent}
              className="btn-transition active:scale-[0.97] px-3 py-1 rounded-lg text-[13px] font-medium text-[#9BA5B4] hover:text-[#F4F6F8] hover:bg-[#161B22] cursor-pointer"
            >
              Current
            </button>
            <button
              type="button"
              onClick={() => onStepPeriod(1)}
              aria-label="Next period"
              className="btn-transition active:scale-[0.97] p-1.5 rounded-lg text-[#9BA5B4] hover:text-[#F4F6F8] hover:bg-[#161B22] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Actionable Due Recurring Banner */}
      {data && data.dueRecurringCount > 0 && (
        <div className="surface-panel rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-[#F59E0B]/30">
          <div className="flex items-center gap-3">
            <Repeat className="w-4 h-4 text-[#F59E0B] shrink-0" />
            <p className="text-[14px] text-[#F4F6F8]">
              You have{" "}
              <span className="font-semibold tabular-nums">
                {data.dueRecurringCount}
              </span>{" "}
              due recurring {data.dueRecurringCount === 1 ? "entry" : "entries"} ready to log.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoRecurring}
            className="btn-transition text-[13px] font-semibold text-[#F59E0B] hover:text-[#FBBF24] flex items-center gap-1 cursor-pointer"
          >
            Review due entries
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Unified 4-KPI Strip */}
      <section aria-label="Period summary" className="surface-panel rounded-2xl overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08]">
          {/* Total Income */}
          <div className="p-5 sm:p-6">
            <p className="text-[13px] font-medium text-[#9BA5B4]">Total income</p>
            {isBusy ? (
              <div aria-busy="true" aria-label="Loading total income">
                <div className="h-8 sm:h-9 w-28 sm:w-36 rounded-lg mt-2 skeleton-shimmer" />
                <div className="h-4 w-32 rounded-md mt-2.5 skeleton-shimmer" />
              </div>
            ) : (
              <div key={dataKey} className="content-reveal">
                <p className="mt-2 font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#10B981] tabular-nums">
                  {formatINR(data.totals.incomePaise)}
                </p>
                <DeltaText
                  deltaPct={data.totals.incomeDeltaPct}
                  previousLabel={data.previousLabel}
                />
              </div>
            )}
          </div>

          {/* Total Expenses */}
          <div className="p-5 sm:p-6">
            <p className="text-[13px] font-medium text-[#9BA5B4]">Total expenses</p>
            {isBusy ? (
              <div aria-busy="true" aria-label="Loading total expenses">
                <div className="h-8 sm:h-9 w-28 sm:w-36 rounded-lg mt-2 skeleton-shimmer" />
                <div className="h-4 w-32 rounded-md mt-2.5 skeleton-shimmer" />
              </div>
            ) : (
              <div key={dataKey} className="content-reveal">
                <p className="mt-2 font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#F43F5E] tabular-nums">
                  {formatINR(data.totals.expensePaise)}
                </p>
                <DeltaText
                  deltaPct={data.totals.expenseDeltaPct}
                  previousLabel={data.previousLabel}
                  invertPolarity
                />
              </div>
            )}
          </div>

          {/* Net Savings */}
          <div className="p-5 sm:p-6">
            <p className="text-[13px] font-medium text-[#9BA5B4]">Net savings</p>
            {isBusy ? (
              <div aria-busy="true" aria-label="Loading net savings">
                <div className="h-8 sm:h-9 w-28 sm:w-36 rounded-lg mt-2 skeleton-shimmer" />
                <div className="h-4 w-32 rounded-md mt-2.5 skeleton-shimmer" />
              </div>
            ) : (
              <div key={dataKey} className="content-reveal">
                <p
                  className={`mt-2 font-display text-2xl sm:text-[28px] font-bold tracking-tight tabular-nums ${
                    data.totals.netPaise < 0 ? "text-[#F43F5E]" : "text-[#F4F6F8]"
                  }`}
                >
                  {formatINR(data.totals.netPaise, { showSign: true })}
                </p>
                <DeltaText
                  deltaPct={data.totals.netDeltaPct}
                  previousLabel={data.previousLabel}
                />
              </div>
            )}
          </div>

          {/* Savings Rate */}
          <div className="p-5 sm:p-6">
            <p className="text-[13px] font-medium text-[#9BA5B4]">Savings rate</p>
            {isBusy ? (
              <div aria-busy="true" aria-label="Loading savings rate">
                <div className="h-8 sm:h-9 w-24 sm:w-28 rounded-lg mt-2 skeleton-shimmer" />
                <div className="h-4 w-32 rounded-md mt-2.5 skeleton-shimmer" />
              </div>
            ) : (
              <div key={dataKey} className="content-reveal">
                <p className="mt-2 font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#F4F6F8] tabular-nums">
                  {data.totals.savingsRate.toFixed(1)}%
                </p>
                <p className="mt-1.5 text-[13px] text-[#737F91] tabular-nums">
                  {data.totals.savingsRateDeltaPts === null
                    ? `No income in ${data.previousLabel}`
                    : `${data.totals.savingsRateDeltaPts > 0 ? "+" : ""}${data.totals.savingsRateDeltaPts.toFixed(1)} pts vs ${data.previousLabel}`}
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Primary Analytical Stage: 8/4 Asymmetric Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8">
          <CashflowChart
            buckets={data?.buckets ?? []}
            period={period}
            loading={isBusy}
            dataKey={dataKey}
            onDrillDown={period !== "monthly" ? onDrillToMonth : undefined}
          />
        </div>
        <div className="lg:col-span-4">
          <CategoryBreakdown
            expenseCategories={data?.expenseCategories ?? []}
            incomeCategories={data?.incomeCategories ?? []}
            loading={isBusy}
            dataKey={dataKey}
          />
        </div>
      </div>

      {/* Secondary Stage: Recent Entries + Budget Pace & Payment Methods */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Entries */}
        <section className="lg:col-span-7 surface-panel rounded-2xl p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-3 mb-4">
            <h2 className="font-display text-[18px] font-bold tracking-tight text-[#F4F6F8]">
              Recent entries
            </h2>
            <button
              type="button"
              onClick={onGoTransactions}
              className="btn-transition text-[13px] font-medium text-[#10B981] hover:underline flex items-center gap-1 cursor-pointer"
            >
              View all
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {isBusy ? (
            <div className="divide-y divide-white/[0.06]" aria-busy="true" aria-label="Loading recent entries">
              {Array.from({ length: 4 }, (_, idx) => (
                <div key={idx} className="py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="w-9 h-9 rounded-xl skeleton-shimmer shrink-0" />
                    <div className="space-y-2 flex-1 max-w-[220px]">
                      <div className="h-4 w-3/4 rounded-md skeleton-shimmer" />
                      <div className="h-3.5 w-1/2 rounded-md skeleton-shimmer" />
                    </div>
                  </div>
                  <div className="h-4 w-20 rounded-md skeleton-shimmer shrink-0" />
                </div>
              ))}
            </div>
          ) : data.recentTransactions.length === 0 ? (
            <div key={dataKey} className="content-reveal flex-1 flex flex-col items-center justify-center py-10 text-center">
              <p className="text-[15px] text-[#9BA5B4]">
                No transactions in {data.label}.
              </p>
              <button
                type="button"
                onClick={onAddEntry}
                className="btn-transition mt-4 rounded-xl bg-[#161B22] hover:bg-[#1C222B] border border-white/10 px-4 py-2 text-[13px] font-medium text-[#F4F6F8] cursor-pointer"
              >
                Add your first entry
              </button>
            </div>
          ) : (
            <div key={dataKey} className="content-reveal divide-y divide-white/[0.06]">
              {data.recentTransactions.map((tx) => (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => onEditTransaction(tx)}
                  className="btn-transition w-full py-3.5 px-2 -mx-2 rounded-xl hover:bg-[#161B22]/60 flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-[#161B22] flex items-center justify-center shrink-0">
                      <CategoryIcon
                        name={tx.categoryIcon}
                        className="w-4 h-4"
                        color={tx.categoryColor}
                      />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-[#F4F6F8] truncate">
                        {tx.note || tx.categoryName}
                      </p>
                      <p className="text-[13px] text-[#9BA5B4] truncate tabular-nums">
                        {tx.categoryName} · {formatShortDate(tx.date)}
                        {tx.paymentMethod ? ` · ${tx.paymentMethod}` : ""}
                        {tx.accountingMonth !== tx.date.slice(0, 7)
                          ? ` · In ${formatYearMonthLabel(tx.accountingMonth, true)}`
                          : ""}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`font-display text-[15px] font-semibold tabular-nums shrink-0 ${
                      tx.type === "income" ? "text-[#10B981]" : "text-[#F43F5E]"
                    }`}
                  >
                    {tx.type === "income" ? "+" : "-"}
                    {formatINR(tx.amountPaise)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Budget Pace & Payment Methods */}
        <section className="lg:col-span-5 surface-panel rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-6">
          {/* Monthly Budget Pace */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="font-display text-[18px] font-bold tracking-tight text-[#F4F6F8]">
                Monthly budget pace
              </h2>
              <button
                type="button"
                onClick={onGoBudgets}
                className="btn-transition text-[13px] font-medium text-[#10B981] hover:underline cursor-pointer"
              >
                Manage
              </button>
            </div>

            {isBusy ? (
              <div className="space-y-2.5 py-1" aria-busy="true" aria-label="Loading budget pace">
                <div className="flex justify-between gap-3">
                  <div className="h-4 w-28 rounded-md skeleton-shimmer" />
                  <div className="h-4 w-32 rounded-md skeleton-shimmer" />
                </div>
                <div className="h-2 w-full rounded-full skeleton-shimmer" />
                <div className="h-3.5 w-24 rounded-md skeleton-shimmer" />
              </div>
            ) : budgetSummary && budgetSummary.overallLimitPaise > 0 ? (
              <div key={dataKey} className="content-reveal">
                <div className="flex items-baseline justify-between gap-2 text-[14px] tabular-nums mb-2">
                  <span className="text-[#F4F6F8] font-medium">
                    {formatINR(budgetSummary.overallSpentPaise)} spent
                  </span>
                  <span className="text-[#9BA5B4]">
                    of {formatINR(budgetSummary.overallLimitPaise)} ({budgetSummary.monthLabel})
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#161B22] overflow-hidden">
                  <div
                    className="h-full rounded-full bar-transition"
                    style={{
                      width: `${Math.min(100, budgetPct)}%`,
                      backgroundColor: budgetBarColor,
                    }}
                  />
                </div>
                <p className="mt-2 text-[13px] text-[#9BA5B4] tabular-nums">
                  {budgetPct.toFixed(0)}% used
                  {budgetSummary.overLimitCount > 0
                    ? ` · ${budgetSummary.overLimitCount} category over limit`
                    : budgetSummary.warningCount > 0
                      ? ` · ${budgetSummary.warningCount} nearing limit`
                      : ""}
                </p>
              </div>
            ) : (
              <div key={dataKey} className="content-reveal py-2">
                <p className="text-[14px] text-[#9BA5B4]">
                  No overall monthly spending limit set yet.
                </p>
                <button
                  type="button"
                  onClick={onGoBudgets}
                  className="btn-transition mt-2 text-[13px] font-medium text-[#10B981] hover:underline cursor-pointer"
                >
                  Set monthly budget
                </button>
              </div>
            )}
          </div>

          <div className="border-t border-white/[0.08] pt-5">
            <h3 className="font-display text-[15px] font-bold text-[#F4F6F8] mb-3">
              Spending by payment method
            </h3>
            {isBusy ? (
              <div className="space-y-2.5" aria-busy="true" aria-label="Loading payment methods">
                {Array.from({ length: 3 }, (_, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-3">
                    <div className="h-4 w-20 rounded-md skeleton-shimmer" />
                    <div className="h-4 w-24 rounded-md skeleton-shimmer" />
                  </div>
                ))}
              </div>
            ) : data.paymentMethods.length === 0 ? (
              <p key={dataKey} className="content-reveal text-[13px] text-[#737F91]">
                No expense entries in this period yet.
              </p>
            ) : (
              <div key={dataKey} className="content-reveal space-y-2.5">
                {data.paymentMethods.map((pm) => (
                  <div
                    key={pm.method}
                    className="flex items-center justify-between gap-3 text-[13px] tabular-nums"
                  >
                    <span className="text-[#9BA5B4]">{pm.method}</span>
                    <div className="flex items-center gap-3">
                      <span className="text-[#F4F6F8] font-medium">
                        {formatINR(pm.totalPaise)}
                      </span>
                      <span className="text-[#737F91] w-10 text-right">
                        {pm.percentage.toFixed(0)}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
