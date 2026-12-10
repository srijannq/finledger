import { useEffect, useState } from "react";
import { Camera, Download, Loader2, Search, Upload } from "lucide-react";
import { formatDisplayDate, formatINR, formatShortDate } from "../../shared/format.ts";
import { formatYearMonthLabel } from "../../shared/periods.ts";
import type {
  Category,
  EntryType,
  PaymentMethod,
  Transaction,
} from "../../shared/types.ts";
import { CsvImportModal } from "../components/CsvImportModal.tsx";
import { api, isAbortError } from "../lib/api.ts";
import { CategoryIcon } from "../lib/icons.tsx";

interface TransactionsPageProps {
  categories: Category[];
  refreshKey: number;
  onLoadingChange?: (loading: boolean) => void;
  onEditTransaction: (tx: Transaction) => void;
  onAddEntry: () => void;
  onOpenScan: () => void;
  onDataMutated: () => void;
}

export function TransactionsPage({
  categories,
  refreshKey,
  onLoadingChange,
  onEditTransaction,
  onAddEntry,
  onOpenScan,
  onDataMutated,
}: TransactionsPageProps) {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadVersion, setLoadVersion] = useState(0);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<EntryType | "">("");
  const [categoryId, setCategoryId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [search]);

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

    api.transactions
      .list(
        {
          search: debouncedSearch || undefined,
          type: typeFilter || undefined,
          categoryId: categoryId || undefined,
          paymentMethod: paymentMethod || undefined,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          limit: 300,
        },
        controller.signal,
      )
      .then((res) => {
        if (!cancelled) {
          setTransactions(res.transactions);
          setTotalCount(res.totalCount);
          setLoadVersion((v) => v + 1);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled && !isAbortError(err)) {
          console.error("Failed to load transactions:", err);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [debouncedSearch, typeFilter, categoryId, paymentMethod, startDate, endDate, refreshKey, localRefresh]);

  const exportUrl = (() => {
    const qs = new URLSearchParams();
    if (startDate) qs.set("startDate", startDate);
    if (endDate) qs.set("endDate", endDate);
    const str = qs.toString();
    return str ? `/api/transactions/export?${str}` : "/api/transactions/export";
  })();

  const incomeSum = transactions
    .filter((t) => t.type === "income")
    .reduce((sum, t) => sum + t.amountPaise, 0);
  const expenseSum = transactions
    .filter((t) => t.type === "expense")
    .reduce((sum, t) => sum + t.amountPaise, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F6F8]">
            Transactions
          </h1>
          {loading && loadVersion === 0 ? (
            <div className="h-4 w-52 rounded skeleton-shimmer mt-1.5" />
          ) : (
            <div className="flex items-center gap-2 mt-1">
              <p className="text-[13px] text-[#9BA5B4] tabular-nums">
                {totalCount} matching {totalCount === 1 ? "entry" : "entries"} · In{" "}
                {formatINR(incomeSum)} · Out {formatINR(expenseSum)}
              </p>
              {loading && (
                <Loader2
                  className="w-3.5 h-3.5 animate-spin text-[#10B981]"
                  aria-label="Loading transactions"
                />
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenScan}
            className="btn-transition rounded-xl bg-[#0F1217] hover:bg-[#161B22] border border-white/10 px-3.5 py-2 text-[13px] font-medium text-[#10B981] flex items-center gap-2 cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            Scan screenshot
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="btn-transition rounded-xl bg-[#0F1217] hover:bg-[#161B22] border border-white/10 px-3.5 py-2 text-[13px] font-medium text-[#F4F6F8] flex items-center gap-2 cursor-pointer"
          >
            <Upload className="w-4 h-4 text-[#9BA5B4]" />
            Import CSV
          </button>
          <a
            href={exportUrl}
            className="btn-transition rounded-xl bg-[#0F1217] hover:bg-[#161B22] border border-white/10 px-3.5 py-2 text-[13px] font-medium text-[#F4F6F8] flex items-center gap-2"
          >
            <Download className="w-4 h-4 text-[#9BA5B4]" />
            Export CSV
          </a>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="surface-panel rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-[#737F91] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notes or categories"
              className="w-full rounded-xl bg-[#161B22] border border-white/10 pl-10 pr-4 py-2 text-[14px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
            />
          </div>

          <div className="md:col-span-3">
            <div className="grid grid-cols-3 rounded-xl bg-[#161B22] p-1 border border-white/[0.08]">
              {(
                [
                  { id: "", label: "All" },
                  { id: "income", label: "Income" },
                  { id: "expense", label: "Expense" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id || "all"}
                  type="button"
                  onClick={() => setTypeFilter(opt.id)}
                  className={`btn-transition py-1.5 rounded-lg text-[13px] font-medium cursor-pointer ${
                    typeFilter === opt.id
                      ? "bg-[#0F1217] text-[#F4F6F8]"
                      : "text-[#9BA5B4] hover:text-[#F4F6F8]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter by category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-xl bg-[#161B22] border border-white/10 px-3 py-2 text-[13px] text-[#F4F6F8] focus:outline-none focus:border-[#10B981]"
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.type})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter by payment method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod | "")}
              className="w-full rounded-xl bg-[#161B22] border border-white/10 px-3 py-2 text-[13px] text-[#F4F6F8] focus:outline-none focus:border-[#10B981]"
            >
              <option value="">All methods</option>
              <option value="UPI">UPI</option>
              <option value="Card">Card</option>
              <option value="Bank">Bank</option>
              <option value="Cash">Cash</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <div className="flex items-center gap-2 text-[13px] text-[#9BA5B4]">
            <span>From</span>
            <input
              type="date"
              aria-label="Start date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-lg bg-[#161B22] border border-white/10 px-2.5 py-1 text-[13px] text-[#F4F6F8] tabular-nums focus:outline-none focus:border-[#10B981]"
            />
          </div>
          <div className="flex items-center gap-2 text-[13px] text-[#9BA5B4]">
            <span>To</span>
            <input
              type="date"
              aria-label="End date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="rounded-lg bg-[#161B22] border border-white/10 px-2.5 py-1 text-[13px] text-[#F4F6F8] tabular-nums focus:outline-none focus:border-[#10B981]"
            />
          </div>
          {(search || typeFilter || categoryId || paymentMethod || startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setTypeFilter("");
                setCategoryId("");
                setPaymentMethod("");
                setStartDate("");
                setEndDate("");
              }}
              className="text-[13px] text-[#10B981] hover:underline cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Transactions List / Table */}
      <div className="surface-panel rounded-2xl overflow-hidden">
        {loading ? (
          <div aria-busy="true" aria-label="Loading transactions">
            {/* Desktop Skeleton Rows */}
            <div className="hidden md:block">
              <div className="border-b border-white/[0.08] px-5 py-3.5 grid grid-cols-12 gap-4 text-[13px] text-[#9BA5B4] font-medium">
                <span className="col-span-2">Date</span>
                <span className="col-span-3">Category</span>
                <span className="col-span-4">Note</span>
                <span className="col-span-1">Method</span>
                <span className="col-span-2 text-right">Amount</span>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {Array.from({ length: 6 }, (_, idx) => (
                  <div key={idx} className="px-5 py-4 grid grid-cols-12 gap-4 items-center">
                    <div className="col-span-2">
                      <div className="h-4 w-20 rounded-md skeleton-shimmer" />
                    </div>
                    <div className="col-span-3 flex items-center gap-2.5">
                      <span className="w-7 h-7 rounded-lg skeleton-shimmer shrink-0" />
                      <div className="h-4 w-24 rounded-md skeleton-shimmer" />
                    </div>
                    <div className="col-span-4">
                      <div className="h-4 w-44 rounded-md skeleton-shimmer" />
                    </div>
                    <div className="col-span-1">
                      <div className="h-4 w-12 rounded-md skeleton-shimmer" />
                    </div>
                    <div className="col-span-2 flex justify-end">
                      <div className="h-4 w-20 rounded-md skeleton-shimmer" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Mobile Skeleton Cards */}
            <div className="md:hidden divide-y divide-white/[0.06]">
              {Array.from({ length: 6 }, (_, idx) => (
                <div key={idx} className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="w-9 h-9 rounded-xl skeleton-shimmer shrink-0" />
                    <div className="space-y-2 flex-1 max-w-[200px]">
                      <div className="h-4 w-3/4 rounded-md skeleton-shimmer" />
                      <div className="h-3.5 w-1/2 rounded-md skeleton-shimmer" />
                    </div>
                  </div>
                  <div className="h-4 w-16 rounded-md skeleton-shimmer shrink-0" />
                </div>
              ))}
            </div>
          </div>
        ) : transactions.length === 0 ? (
          <div key={loadVersion} className="content-reveal p-12 text-center">
            <p className="text-[15px] text-[#9BA5B4]">
              No transactions match your current filters.
            </p>
            <button
              type="button"
              onClick={onAddEntry}
              className="btn-transition mt-4 rounded-xl bg-[#10B981] hover:bg-[#0EA572] text-[#04140E] font-semibold text-[14px] px-4 py-2.5 cursor-pointer"
            >
              Add entry
            </button>
          </div>
        ) : (
          <div key={loadVersion} className="content-reveal">
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-white/[0.08] text-[13px] text-[#9BA5B4]">
                  <tr>
                    <th className="py-3.5 px-5 font-medium">Date</th>
                    <th className="py-3.5 px-4 font-medium">Category</th>
                    <th className="py-3.5 px-4 font-medium">Note</th>
                    <th className="py-3.5 px-4 font-medium">Method</th>
                    <th className="py-3.5 px-5 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-[14px]">
                  {transactions.map((tx) => (
                    <tr
                      key={tx.id}
                      onClick={() => onEditTransaction(tx)}
                      className="btn-transition hover:bg-[#161B22]/60 cursor-pointer"
                    >
                      <td className="py-3.5 px-5 text-[#9BA5B4] tabular-nums whitespace-nowrap">
                        <span>{formatDisplayDate(tx.date)}</span>
                        {tx.accountingMonth !== tx.date.slice(0, 7) && (
                          <span className="block text-[13px] text-[#737F91]">
                            Counted in {formatYearMonthLabel(tx.accountingMonth, true)}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <span className="w-7 h-7 rounded-lg bg-[#161B22] flex items-center justify-center shrink-0">
                            <CategoryIcon
                              name={tx.categoryIcon}
                              className="w-3.5 h-3.5"
                              color={tx.categoryColor}
                            />
                          </span>
                          <span className="text-[#F4F6F8] font-medium">
                            {tx.categoryName}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-[#9BA5B4] max-w-xs truncate">
                        {tx.note || tx.categoryName}
                      </td>
                      <td className="py-3.5 px-4 text-[#9BA5B4]">
                        {tx.paymentMethod ?? "None"}
                      </td>
                      <td
                        className={`py-3.5 px-5 text-right font-display font-semibold tabular-nums whitespace-nowrap ${
                          tx.type === "income" ? "text-[#10B981]" : "text-[#F43F5E]"
                        }`}
                      >
                        {tx.type === "income" ? "+" : "-"}
                        {formatINR(tx.amountPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-white/[0.06]">
              {transactions.map((tx) => (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => onEditTransaction(tx)}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:bg-[#161B22]/70 cursor-pointer"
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
          </div>
        )}
      </div>

      <CsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          setLocalRefresh((r) => r + 1);
          onDataMutated();
        }}
      />
    </div>
  );
}
