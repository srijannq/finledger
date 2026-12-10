import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Check, Pause, Play, Plus, SkipForward, Trash2, X } from "lucide-react";
import {
  formatDisplayDate,
  formatINR,
  paiseToRupeeInput,
  parseINRToPaise,
} from "../../shared/format.ts";
import { todayISO } from "../../shared/periods.ts";
import type {
  Category,
  EntryType,
  PaymentMethod,
  RecurringFrequency,
  RecurringRule,
} from "../../shared/types.ts";
import { api, ApiError, isAbortError } from "../lib/api.ts";
import { CategoryIcon } from "../lib/icons.tsx";

interface RecurringPageProps {
  categories: Category[];
  refreshKey: number;
  onLoadingChange?: (loading: boolean) => void;
  onDataMutated: () => void;
}

const PAYMENT_METHODS: PaymentMethod[] = ["UPI", "Card", "Bank", "Cash"];

export function RecurringPage({
  categories,
  refreshKey,
  onLoadingChange,
  onDataMutated,
}: RecurringPageProps) {
  const [rules, setRules] = useState<RecurringRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadVersion, setLoadVersion] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<RecurringRule | null>(null);

  const [title, setTitle] = useState("");
  const [type, setType] = useState<EntryType>("expense");
  const [amountInput, setAmountInput] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | null>("UPI");
  const [frequency, setFrequency] = useState<RecurringFrequency>("monthly");
  const [dayOfMonth, setDayOfMonth] = useState("1");
  const [nextDueDate, setNextDueDate] = useState(todayISO());
  const [countsNextMonth, setCountsNextMonth] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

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

    api.recurring
      .list(controller.signal)
      .then((res) => {
        if (!cancelled) {
          setRules(res.rules);
          setLoadVersion((v) => v + 1);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled && !isAbortError(err)) {
          console.error("Failed to load recurring rules:", err);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [refreshKey]);

  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.recurring.list();
      setRules(res.rules);
      setLoadVersion((v) => v + 1);
    } finally {
      setLoading(false);
    }
  }, []);

  function openNewForm() {
    setEditingRule(null);
    setTitle("");
    setType("expense");
    setAmountInput("");
    const defCat = categories.find((c) => c.type === "expense");
    setCategoryId(defCat?.id ?? "");
    setPaymentMethod("UPI");
    setFrequency("monthly");
    setDayOfMonth(String(new Date().getDate()));
    setNextDueDate(todayISO());
    setCountsNextMonth(false);
    setNote("");
    setError("");
    setFormOpen(true);
  }

  function openEditForm(rule: RecurringRule) {
    setEditingRule(rule);
    setTitle(rule.title);
    setType(rule.type);
    setAmountInput(paiseToRupeeInput(rule.amountPaise));
    setCategoryId(rule.categoryId);
    setPaymentMethod(rule.paymentMethod);
    setFrequency(rule.frequency);
    setDayOfMonth(String(rule.dayOfMonth));
    setNextDueDate(rule.nextDueDate);
    setCountsNextMonth(rule.countsNextMonth);
    setNote(rule.note);
    setError("");
    setFormOpen(true);
  }

  function handleTypeSwitch(nextType: EntryType) {
    setType(nextType);
    const matching = categories.filter((c) => c.type === nextType);
    if (!matching.some((c) => c.id === categoryId)) {
      const nextCat = matching[0];
      setCategoryId(nextCat?.id ?? "");
      const dayNum = Number(dayOfMonth) || 1;
      if (nextType === "income" && nextCat && /salary/i.test(nextCat.name) && dayNum >= 24) {
        setCountsNextMonth(true);
      } else if (nextType === "expense") {
        setCountsNextMonth(false);
      }
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError("");
    const amountPaise = parseINRToPaise(amountInput);
    if (!title.trim()) {
      setError("Enter a title (e.g. Monthly Rent or Salary).");
      return;
    }
    if (!amountPaise) {
      setError("Enter a valid amount greater than ₹0.");
      return;
    }
    const dayNum = Math.min(31, Math.max(1, Number(dayOfMonth) || 1));
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        type,
        amountPaise,
        categoryId,
        paymentMethod,
        note,
        frequency,
        dayOfMonth: dayNum,
        nextDueDate,
        active: editingRule ? editingRule.active : true,
        countsNextMonth: type === "income" ? countsNextMonth : false,
      };
      if (editingRule) {
        await api.recurring.update(editingRule.id, payload);
      } else {
        await api.recurring.create(payload);
      }
      setFormOpen(false);
      await loadRules();
      onDataMutated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save template.");
    } finally {
      setSaving(false);
    }
  }

  async function handleLogNow(rule: RecurringRule) {
    setBusyId(rule.id);
    try {
      await api.recurring.log(rule.id);
      await loadRules();
      onDataMutated();
    } finally {
      setBusyId(null);
    }
  }

  async function handleSkip(rule: RecurringRule) {
    setBusyId(rule.id);
    try {
      await api.recurring.skip(rule.id);
      await loadRules();
      onDataMutated();
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleActive(rule: RecurringRule) {
    setBusyId(rule.id);
    try {
      await api.recurring.update(rule.id, {
        title: rule.title,
        type: rule.type,
        amountPaise: rule.amountPaise,
        categoryId: rule.categoryId,
        paymentMethod: rule.paymentMethod,
        note: rule.note,
        frequency: rule.frequency,
        dayOfMonth: rule.dayOfMonth,
        nextDueDate: rule.nextDueDate,
        active: !rule.active,
        countsNextMonth: rule.countsNextMonth,
      });
      await loadRules();
      onDataMutated();
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    setBusyId(id);
    try {
      await api.recurring.delete(id);
      await loadRules();
      onDataMutated();
    } finally {
      setBusyId(null);
    }
  }

  const dueRules = rules.filter((r) => r.isDue);
  const filteredCats = categories.filter((c) => c.type === type);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F6F8]">
            Recurring entries
          </h1>
          <p className="text-[13px] text-[#9BA5B4] mt-1">
            Templates for salary, rent, SIPs, and subscriptions with 1-tap logging
          </p>
        </div>

        <button
          type="button"
          onClick={openNewForm}
          className="btn-transition self-start sm:self-auto rounded-xl bg-[#10B981] hover:bg-[#0EA572] text-[#04140E] font-semibold text-[14px] px-4 py-2.5 flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          New recurring rule
        </button>
      </div>

      {/* Due Now Section */}
      {dueRules.length > 0 && (
        <section className="surface-panel rounded-2xl p-5 sm:p-6 border-[#F59E0B]/30 space-y-4">
          <h2 className="font-display text-[18px] font-bold text-[#F4F6F8]">
            Due now ({dueRules.length})
          </h2>
          <div className="divide-y divide-white/[0.06]">
            {dueRules.map((rule) => (
              <div
                key={rule.id}
                className="py-3.5 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-[#161B22] flex items-center justify-center shrink-0">
                    <CategoryIcon
                      name={rule.categoryIcon}
                      className="w-4 h-4"
                      color={rule.categoryColor}
                    />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-[#F4F6F8] truncate">
                      {rule.title}
                    </p>
                    <p className="text-[13px] text-[#9BA5B4] tabular-nums">
                      Due {formatDisplayDate(rule.nextDueDate)} · {rule.categoryName} ·{" "}
                      <span
                        className={
                          rule.type === "income" ? "text-[#10B981]" : "text-[#F43F5E]"
                        }
                      >
                        {formatINR(rule.amountPaise)}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === rule.id}
                    onClick={() => handleSkip(rule)}
                    className="btn-transition rounded-xl bg-[#161B22] hover:bg-[#1C222B] border border-white/10 px-3 py-2 text-[13px] font-medium text-[#9BA5B4] hover:text-[#F4F6F8] flex items-center gap-1.5 cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    Skip
                  </button>
                  <button
                    type="button"
                    disabled={busyId === rule.id}
                    onClick={() => handleLogNow(rule)}
                    className="btn-transition rounded-xl bg-[#10B981] hover:bg-[#0EA572] px-3.5 py-2 text-[13px] font-semibold text-[#04140E] flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    Log now
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* All Rules */}
      <section className="surface-panel rounded-2xl p-5 sm:p-6">
        <h2 className="font-display text-[18px] font-bold text-[#F4F6F8] mb-4">
          All templates
        </h2>

        {loading ? (
          <div className="divide-y divide-white/[0.06]" aria-busy="true" aria-label="Loading templates">
            {Array.from({ length: 4 }, (_, idx) => (
              <div
                key={idx}
                className="py-4 first:pt-1 last:pb-0 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="w-9 h-9 rounded-xl skeleton-shimmer shrink-0" />
                  <div className="space-y-2 flex-1 max-w-[240px]">
                    <div className="h-4 w-2/3 rounded-md skeleton-shimmer" />
                    <div className="h-3.5 w-1/2 rounded-md skeleton-shimmer" />
                  </div>
                </div>
                <div className="h-4 w-20 rounded-md skeleton-shimmer shrink-0" />
              </div>
            ))}
          </div>
        ) : rules.length === 0 ? (
          <div key={loadVersion} className="content-reveal py-10 text-center">
            <p className="text-[15px] text-[#9BA5B4]">
              No recurring rules created yet.
            </p>
          </div>
        ) : (
          <div key={loadVersion} className="content-reveal divide-y divide-white/[0.06]">
            {rules.map((rule) => (
              <div
                key={rule.id}
                className="py-4 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => openEditForm(rule)}
                  className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                >
                  <span className="w-9 h-9 rounded-xl bg-[#161B22] flex items-center justify-center shrink-0">
                    <CategoryIcon
                      name={rule.categoryIcon}
                      className="w-4 h-4"
                      color={rule.categoryColor}
                    />
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`text-[15px] font-medium truncate ${
                        rule.active ? "text-[#F4F6F8]" : "text-[#737F91]"
                      }`}
                    >
                      {rule.title}
                    </p>
                    <p className="text-[13px] text-[#9BA5B4] tabular-nums">
                      <span className="capitalize">{rule.frequency}</span> · Next{" "}
                      {formatDisplayDate(rule.nextDueDate)} · {rule.categoryName}
                      {rule.countsNextMonth ? " · Counts next month" : ""}
                      {!rule.active ? " · Paused" : ""}
                    </p>
                  </div>
                </button>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <span
                    className={`font-display text-[15px] font-semibold tabular-nums ${
                      rule.type === "income" ? "text-[#10B981]" : "text-[#F43F5E]"
                    }`}
                  >
                    {rule.type === "income" ? "+" : "-"}
                    {formatINR(rule.amountPaise)}
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={busyId === rule.id}
                      onClick={() => handleToggleActive(rule)}
                      aria-label={rule.active ? "Pause rule" : "Resume rule"}
                      className="btn-transition p-2 rounded-lg text-[#9BA5B4] hover:text-[#F4F6F8] hover:bg-[#161B22] cursor-pointer"
                    >
                      {rule.active ? (
                        <Pause className="w-4 h-4" />
                      ) : (
                        <Play className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === rule.id}
                      onClick={() => handleDelete(rule.id)}
                      aria-label={`Delete ${rule.title}`}
                      className="btn-transition p-2 rounded-lg text-[#737F91] hover:text-[#F43F5E] hover:bg-[#161B22] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Create / Edit Rule Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingRule ? "Edit recurring rule" : "New recurring rule"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setFormOpen(false);
          }}
        >
          <div className="surface-panel rounded-2xl w-full max-w-lg max-h-[90dvh] flex flex-col">
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h2 className="font-display text-[18px] font-bold text-[#F4F6F8]">
                {editingRule ? "Edit recurring rule" : "New recurring rule"}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Close"
                className="btn-transition p-2 rounded-lg text-[#9BA5B4] hover:text-[#F4F6F8] hover:bg-[#161B22] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-2 rounded-xl bg-[#161B22] p-1 border border-white/[0.08]">
                {(["expense", "income"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleTypeSwitch(t)}
                    className={`btn-transition py-2 rounded-lg text-[14px] font-semibold cursor-pointer ${
                      type === t
                        ? t === "expense"
                          ? "bg-[#F43F5E]/20 text-[#F43F5E]"
                          : "bg-[#10B981]/20 text-[#10B981]"
                        : "text-[#9BA5B4] hover:text-[#F4F6F8]"
                    }`}
                  >
                    {t === "expense" ? "Expense" : "Income"}
                  </button>
                ))}
              </div>

              <div>
                <label htmlFor="rec-title" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                  Title
                </label>
                <input
                  id="rec-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Monthly Rent, Salary, Nifty 50 SIP"
                  className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-2.5 text-[15px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="rec-amount" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                    Amount (INR)
                  </label>
                  <input
                    id="rec-amount"
                    type="text"
                    inputMode="decimal"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="25000"
                    className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-2.5 text-[15px] text-[#F4F6F8] tabular-nums focus:outline-none focus:border-[#10B981]"
                  />
                </div>
                <div>
                  <label htmlFor="rec-category" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                    Category
                  </label>
                  <select
                    id="rec-category"
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full rounded-xl bg-[#161B22] border border-white/10 px-3 py-2.5 text-[15px] text-[#F4F6F8] focus:outline-none focus:border-[#10B981]"
                  >
                    {filteredCats.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="rec-freq" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                    Frequency
                  </label>
                  <select
                    id="rec-freq"
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
                    className="w-full rounded-xl bg-[#161B22] border border-white/10 px-3 py-2.5 text-[14px] text-[#F4F6F8] focus:outline-none focus:border-[#10B981]"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="rec-day" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                    Day of month
                  </label>
                  <input
                    id="rec-day"
                    type="number"
                    min={1}
                    max={31}
                    value={dayOfMonth}
                    onChange={(e) => setDayOfMonth(e.target.value)}
                    className="w-full rounded-xl bg-[#161B22] border border-white/10 px-3 py-2.5 text-[14px] text-[#F4F6F8] tabular-nums focus:outline-none focus:border-[#10B981]"
                  />
                </div>
                <div>
                  <label htmlFor="rec-next" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                    Next due date
                  </label>
                  <input
                    id="rec-next"
                    type="date"
                    value={nextDueDate}
                    onChange={(e) => setNextDueDate(e.target.value)}
                    className="w-full rounded-xl bg-[#161B22] border border-white/10 px-3 py-2.5 text-[14px] text-[#F4F6F8] tabular-nums focus:outline-none focus:border-[#10B981]"
                  />
                </div>
              </div>

              <div>
                <span className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                  Payment method
                </span>
                <div className="grid grid-cols-5 gap-1 rounded-xl bg-[#161B22] p-1 border border-white/[0.08]">
                  {PAYMENT_METHODS.map((pm) => (
                    <button
                      key={pm}
                      type="button"
                      onClick={() => setPaymentMethod(pm)}
                      className={`btn-transition py-1.5 rounded-lg text-[13px] font-medium cursor-pointer ${
                        paymentMethod === pm
                          ? "bg-[#0F1217] text-[#F4F6F8]"
                          : "text-[#9BA5B4]"
                      }`}
                    >
                      {pm}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setPaymentMethod(null)}
                    className={`btn-transition py-1.5 rounded-lg text-[13px] font-medium cursor-pointer ${
                      paymentMethod === null
                        ? "bg-[#0F1217] text-[#F4F6F8]"
                        : "text-[#9BA5B4]"
                    }`}
                  >
                    None
                  </button>
                </div>
              </div>

              {type === "income" && (
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={countsNextMonth}
                    onChange={(e) => setCountsNextMonth(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-white/20 bg-[#161B22] accent-[#10B981]"
                  />
                  <span className="text-[13px] text-[#9BA5B4]">
                    Count toward next month and start pay cycle when logged
                  </span>
                </label>
              )}

              <div>
                <label htmlFor="rec-note" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                  Note (optional)
                </label>
                <input
                  id="rec-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional default note"
                  className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-2.5 text-[14px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
                />
              </div>

              {error && (
                <p className="text-[13px] text-[#F43F5E]" role="alert">
                  {error}
                </p>
              )}

              <div className="pt-2 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="btn-transition rounded-xl bg-[#161B22] px-4 py-2.5 text-[14px] font-medium text-[#F4F6F8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-transition rounded-xl bg-[#10B981] hover:bg-[#0EA572] disabled:opacity-60 text-[#04140E] font-semibold text-[14px] px-5 py-2.5 cursor-pointer"
                >
                  {saving ? "Saving..." : "Save template"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
