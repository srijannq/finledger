import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, Loader2, Plus, Trash2 } from "lucide-react";
import { formatINR, paiseToRupeeInput, parseINRToPaise } from "../../shared/format.ts";
import { getMonthLabel, parseYearMonth, stepPeriod } from "../../shared/periods.ts";
import type { BudgetsResponse, Category } from "../../shared/types.ts";
import { api, ApiError, isAbortError } from "../lib/api.ts";
import { CategoryIcon } from "../lib/icons.tsx";

interface BudgetsPageProps {
  categories: Category[];
  activeCycleMonth: string;
  refreshKey: number;
  onLoadingChange?: (loading: boolean) => void;
  onDataMutated: () => void;
}

export function BudgetsPage({
  categories,
  activeCycleMonth,
  refreshKey,
  onLoadingChange,
  onDataMutated,
}: BudgetsPageProps) {
  const initialYm = parseYearMonth(activeCycleMonth);
  const [year, setYear] = useState(initialYm.year);
  const [month, setMonth] = useState(initialYm.month);
  const [data, setData] = useState<BudgetsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadVersion, setLoadVersion] = useState(0);

  const [overallInput, setOverallInput] = useState("");
  const [savingOverall, setSavingOverall] = useState(false);

  const [selectedCategoryId, setSelectedCategoryId] = useState("");
  const [catLimitInput, setCatLimitInput] = useState("");
  const [savingCat, setSavingCat] = useState(false);
  const [error, setError] = useState("");

  const expenseCategories = categories.filter((c) => c.type === "expense");
  const monthLabel = getMonthLabel(year, month);

  useEffect(() => {
    onLoadingChange?.(loading);
  }, [loading, onLoadingChange]);

  useEffect(() => {
    return () => {
      onLoadingChange?.(false);
    };
  }, [onLoadingChange]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setLoading(true);

    api.budgets
      .get(year, month, controller.signal)
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setOverallInput(paiseToRupeeInput(res.overallLimitPaise));
          setLoadVersion((v) => v + 1);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled && !isAbortError(err)) {
          console.error("Failed to load budgets:", err);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [year, month, refreshKey]);

  const reloadBudgets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.budgets.get(year, month);
      setData(res);
      setOverallInput(paiseToRupeeInput(res.overallLimitPaise));
      setLoadVersion((v) => v + 1);
    } finally {
      setLoading(false);
    }
  }, [year, month]);

  useEffect(() => {
    if (!selectedCategoryId && expenseCategories.length > 0) {
      setSelectedCategoryId(expenseCategories[0].id);
    }
  }, [expenseCategories, selectedCategoryId]);

  function handleStepMonth(delta: number) {
    const next = stepPeriod(
      { period: "monthly", year, month, quarter: 1, mode: "calendar" },
      delta,
    );
    setYear(next.year);
    setMonth(next.month);
  }

  async function handleSaveOverall(e: FormEvent) {
    e.preventDefault();
    setError("");
    const trimmed = overallInput.trim();
    const paise = trimmed === "" || trimmed === "0" ? 0 : parseINRToPaise(trimmed);
    if (paise === null) {
      setError("Enter a valid overall budget amount or leave blank to clear.");
      return;
    }
    setSavingOverall(true);
    try {
      await api.settings.update({ overallMonthlyBudgetPaise: paise });
      await reloadBudgets();
      onDataMutated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save overall budget.");
    } finally {
      setSavingOverall(false);
    }
  }

  async function handleAddCategoryBudget(e: FormEvent) {
    e.preventDefault();
    setError("");
    const paise = parseINRToPaise(catLimitInput);
    if (!paise) {
      setError("Enter a valid monthly limit greater than ₹0.");
      return;
    }
    if (!selectedCategoryId) {
      setError("Select an expense category.");
      return;
    }
    setSavingCat(true);
    try {
      await api.budgets.upsert(selectedCategoryId, paise);
      setCatLimitInput("");
      await reloadBudgets();
      onDataMutated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save category budget.");
    } finally {
      setSavingCat(false);
    }
  }

  async function handleRemoveBudget(id: string) {
    await api.budgets.delete(id);
    await reloadBudgets();
    onDataMutated();
  }

  const overallPct = data?.overallPercentUsed ?? 0;
  const overallColor =
    overallPct >= 100 ? "#F43F5E" : overallPct >= 80 ? "#F59E0B" : "#10B981";

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F6F8]">
            Monthly budgets
          </h1>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <p className="text-[13px] text-[#9BA5B4]">
              Track spending limits for {monthLabel}
            </p>
            {loading && (
              <span className="inline-flex items-center gap-1.5 text-[13px] text-[#10B981]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Loading</span>
              </span>
            )}
          </div>
        </div>

        <div className="inline-flex items-center rounded-xl bg-[#0F1217] border border-white/[0.08] p-1 self-start">
          <button
            type="button"
            onClick={() => handleStepMonth(-1)}
            aria-label="Previous month"
            className="btn-transition active:scale-[0.97] p-1.5 rounded-lg text-[#9BA5B4] hover:text-[#F4F6F8] hover:bg-[#161B22] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-3 text-[13px] font-medium text-[#F4F6F8] tabular-nums">
            {monthLabel}
          </span>
          <button
            type="button"
            onClick={() => handleStepMonth(1)}
            aria-label="Next month"
            className="btn-transition active:scale-[0.97] p-1.5 rounded-lg text-[#9BA5B4] hover:text-[#F4F6F8] hover:bg-[#161B22] cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Overall Monthly Budget */}
      <section className="surface-panel rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="flex-1">
            <h2 className="font-display text-[18px] font-bold text-[#F4F6F8]">
              Overall monthly cap
            </h2>
            {loading ? (
              <div className="mt-3 max-w-xl space-y-2.5" aria-busy="true" aria-label="Loading overall budget">
                <div className="flex justify-between gap-3">
                  <div className="h-4 w-28 rounded-md skeleton-shimmer" />
                  <div className="h-4 w-24 rounded-md skeleton-shimmer" />
                </div>
                <div className="h-2.5 w-full rounded-full skeleton-shimmer" />
              </div>
            ) : data && data.overallLimitPaise > 0 ? (
              <div key={`${year}-${month}-${loadVersion}`} className="content-reveal mt-3 max-w-xl">
                <div className="flex items-baseline justify-between gap-2 text-[14px] tabular-nums mb-2">
                  <span className="text-[#F4F6F8] font-semibold">
                    {formatINR(data.overallSpentPaise)} spent
                  </span>
                  <span className="text-[#9BA5B4]">
                    of {formatINR(data.overallLimitPaise)} ({overallPct.toFixed(0)}%)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#161B22] overflow-hidden">
                  <div
                    className="h-full rounded-full bar-transition"
                    style={{
                      width: `${Math.min(100, overallPct)}%`,
                      backgroundColor: overallColor,
                    }}
                  />
                </div>
              </div>
            ) : (
              <p key={`${year}-${month}-${loadVersion}`} className="content-reveal mt-1.5 text-[14px] text-[#9BA5B4]">
                Set an overall monthly spending target to monitor your total burn pace.
              </p>
            )}
          </div>

          <form onSubmit={handleSaveOverall} className="flex items-center gap-2.5">
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[14px] text-[#9BA5B4]">
                ₹
              </span>
              <input
                type="text"
                inputMode="decimal"
                aria-label="Overall monthly cap in INR"
                value={overallInput}
                onChange={(e) => setOverallInput(e.target.value)}
                placeholder="50000"
                className="w-40 rounded-xl bg-[#161B22] border border-white/10 pl-8 pr-3 py-2.5 text-[14px] text-[#F4F6F8] tabular-nums focus:outline-none focus:border-[#10B981]"
              />
            </div>
            <button
              type="submit"
              disabled={savingOverall}
              className="btn-transition rounded-xl bg-[#10B981] hover:bg-[#0EA572] disabled:opacity-60 text-[#04140E] font-semibold text-[14px] px-4 py-2.5 cursor-pointer"
            >
              {savingOverall ? "Saving..." : "Update cap"}
            </button>
          </form>
        </div>
      </section>

      {/* Add / Update Category Budget */}
      <section className="surface-panel rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-[18px] font-bold text-[#F4F6F8]">
              Category limits
            </h2>
            <p className="text-[13px] text-[#9BA5B4] mt-0.5">
              Set monthly spending caps on individual expense categories.
            </p>
          </div>

          <form onSubmit={handleAddCategoryBudget} className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Expense category"
              value={selectedCategoryId}
              onChange={(e) => setSelectedCategoryId(e.target.value)}
              className="rounded-xl bg-[#161B22] border border-white/10 px-3 py-2.5 text-[14px] text-[#F4F6F8] focus:outline-none focus:border-[#10B981]"
            >
              {expenseCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[14px] text-[#9BA5B4]">
                ₹
              </span>
              <input
                type="text"
                inputMode="decimal"
                aria-label="Category limit in INR"
                value={catLimitInput}
                onChange={(e) => setCatLimitInput(e.target.value)}
                placeholder="Limit"
                className="w-32 rounded-xl bg-[#161B22] border border-white/10 pl-8 pr-3 py-2.5 text-[14px] text-[#F4F6F8] tabular-nums focus:outline-none focus:border-[#10B981]"
              />
            </div>
            <button
              type="submit"
              disabled={savingCat}
              className="btn-transition rounded-xl bg-[#161B22] hover:bg-[#1C222B] border border-white/10 text-[#F4F6F8] font-medium text-[14px] px-4 py-2.5 flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#10B981]" />
              Save limit
            </button>
          </form>
        </div>

        {error && (
          <p className="text-[13px] text-[#F43F5E]" role="alert">
            {error}
          </p>
        )}

        {loading ? (
          <div className="divide-y divide-white/[0.06]" aria-busy="true" aria-label="Loading category budgets">
            {Array.from({ length: 4 }, (_, idx) => (
              <div key={idx} className="py-4 first:pt-2 last:pb-0 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg skeleton-shimmer shrink-0" />
                    <div className="h-4 w-28 rounded-md skeleton-shimmer" />
                  </div>
                  <div className="h-4 w-28 rounded-md skeleton-shimmer" />
                </div>
                <div className="h-2 rounded-full skeleton-shimmer" />
                <div className="h-3.5 w-36 rounded-md skeleton-shimmer" />
              </div>
            ))}
          </div>
        ) : !data || data.items.length === 0 ? (
          <p key={`${year}-${month}-${loadVersion}`} className="content-reveal text-[14px] text-[#9BA5B4] py-4">
            No category limits configured yet.
          </p>
        ) : (
          <div key={`${year}-${month}-${loadVersion}`} className="content-reveal divide-y divide-white/[0.06]">
            {data.items.map((item) => {
              const barColor =
                item.percentUsed >= 100
                  ? "#F43F5E"
                  : item.percentUsed >= 80
                    ? "#F59E0B"
                    : "#10B981";
              const remaining = item.monthlyLimitPaise - item.spentPaise;
              return (
                <div key={item.id} className="py-4 first:pt-2 last:pb-0">
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-[#161B22] flex items-center justify-center shrink-0">
                        <CategoryIcon
                          name={item.categoryIcon}
                          className="w-4 h-4"
                          color={item.categoryColor}
                        />
                      </span>
                      <span className="text-[15px] font-medium text-[#F4F6F8] truncate">
                        {item.categoryName}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 tabular-nums">
                      <span className="text-[14px] text-[#F4F6F8] font-medium">
                        {formatINR(item.spentPaise)} / {formatINR(item.monthlyLimitPaise)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveBudget(item.id)}
                        aria-label={`Remove ${item.categoryName} budget`}
                        className="btn-transition p-1.5 rounded-lg text-[#737F91] hover:text-[#F43F5E] hover:bg-[#161B22] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-[#161B22] overflow-hidden">
                    <div
                      className="h-full rounded-full bar-transition"
                      style={{
                        width: `${Math.min(100, item.percentUsed)}%`,
                        backgroundColor: barColor,
                      }}
                    />
                  </div>
                  <p className="mt-1.5 text-[13px] text-[#9BA5B4] tabular-nums">
                    {item.percentUsed.toFixed(0)}% used ·{" "}
                    {remaining >= 0
                      ? `${formatINR(remaining)} remaining`
                      : `${formatINR(Math.abs(remaining))} over limit`}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
