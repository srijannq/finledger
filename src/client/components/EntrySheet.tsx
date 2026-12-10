import { useEffect, useState, type FormEvent } from "react";
import { Camera, Trash2, X } from "lucide-react";
import { paiseToRupeeInput, parseINRToPaise } from "../../shared/format.ts";
import {
  formatYearMonthLabel,
  inferDefaultAccountingMonth,
  isLateInMonth,
  nextYearMonth,
  todayISO,
  yesterdayISO,
} from "../../shared/periods.ts";
import type {
  Category,
  CycleAnchor,
  EntryType,
  PaymentMethod,
  Transaction,
} from "../../shared/types.ts";
import { api, ApiError } from "../lib/api.ts";
import { CategoryIcon } from "../lib/icons.tsx";

interface EntrySheetProps {
  open: boolean;
  editing: Transaction | null;
  categories: Category[];
  cycleAnchors: CycleAnchor[];
  onClose: () => void;
  onSaved: (savedTx?: Transaction) => void;
  onOpenScan?: () => void;
}

const PAYMENT_METHODS: PaymentMethod[] = ["UPI", "Card", "Bank", "Cash"];

export function EntrySheet({
  open,
  editing,
  categories,
  cycleAnchors,
  onClose,
  onSaved,
  onOpenScan,
}: EntrySheetProps) {
  const [type, setType] = useState<EntryType>("expense");
  const [amountInput, setAmountInput] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [date, setDate] = useState(todayISO());
  const [accountingMonth, setAccountingMonth] = useState(todayISO().slice(0, 7));
  const [startsCycle, setStartsCycle] = useState(false);
  const [userTouchedCycle, setUserTouchedCycle] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | null>("UPI");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    if (editing) {
      setType(editing.type);
      setAmountInput(paiseToRupeeInput(editing.amountPaise));
      setCategoryId(editing.categoryId);
      setDate(editing.date);
      setAccountingMonth(editing.accountingMonth || editing.date.slice(0, 7));
      setStartsCycle(editing.startsCycle);
      setUserTouchedCycle(true);
      setPaymentMethod(editing.paymentMethod);
      setNote(editing.note);
    } else {
      const today = todayISO();
      const defaultCat = categories.find((c) => c.type === "expense");
      const inferred = inferDefaultAccountingMonth({
        date: today,
        type: "expense",
        categoryName: defaultCat?.name,
        anchors: cycleAnchors,
      });
      setType("expense");
      setAmountInput("");
      setCategoryId(defaultCat?.id ?? "");
      setDate(today);
      setAccountingMonth(inferred.accountingMonth);
      setStartsCycle(inferred.startsCycle);
      setUserTouchedCycle(false);
      setPaymentMethod("UPI");
      setNote("");
    }
  }, [open, editing, categories, cycleAnchors]);

  // Auto-infer accountingMonth & startsCycle for new entries until manually overridden
  useEffect(() => {
    if (!open || editing || userTouchedCycle) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const cat = categories.find((c) => c.id === categoryId);
    const inferred = inferDefaultAccountingMonth({
      date,
      type,
      categoryName: cat?.name,
      anchors: cycleAnchors,
    });
    setAccountingMonth(inferred.accountingMonth);
    setStartsCycle(inferred.startsCycle);
  }, [open, editing, userTouchedCycle, date, type, categoryId, categories, cycleAnchors]);

  const filteredCategories = categories.filter((c) => c.type === type);

  function handleTypeSwitch(nextType: EntryType) {
    setType(nextType);
    const matching = categories.filter((c) => c.type === nextType);
    if (!matching.some((c) => c.id === categoryId)) {
      setCategoryId(matching[0]?.id ?? "");
    }
  }

  const calMonth = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? date.slice(0, 7)
    : todayISO().slice(0, 7);
  const nextMonth = nextYearMonth(calMonth);
  const hasAnchorForNextMonth = cycleAnchors.some(
    (a) => a.accountingMonth === nextMonth && a.date <= date,
  );
  const showCycleControl =
    type === "income" ||
    isLateInMonth(date) ||
    accountingMonth !== calMonth ||
    hasAnchorForNextMonth;

  const isCountedNextMonth = accountingMonth === nextMonth;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");

    const amountPaise = parseINRToPaise(amountInput);
    if (!amountPaise) {
      setError("Enter a valid amount greater than ₹0.");
      return;
    }
    if (!categoryId) {
      setError("Select a category.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError("Select a valid date.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        type,
        amountPaise,
        categoryId,
        date,
        accountingMonth,
        startsCycle: type === "income" ? startsCycle : false,
        note,
        paymentMethod,
      };
      const res = editing
        ? await api.transactions.update(editing.id, payload)
        : await api.transactions.create(payload);
      onSaved(res.transaction);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save entry.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!editing) return;
    setDeleting(true);
    setError("");
    try {
      await api.transactions.delete(editing.id);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete entry.");
    } finally {
      setDeleting(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-stretch md:justify-end bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={editing ? "Edit entry" : "Add entry"}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full md:max-w-md bg-[#0F1217] border-t md:border-t-0 md:border-l border-white/10 rounded-t-2xl md:rounded-none max-h-[92dvh] md:max-h-dvh flex flex-col">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <h2 className="font-display text-[18px] font-bold text-[#F4F6F8]">
            {editing ? "Edit entry" : "New entry"}
          </h2>
          <div className="flex items-center gap-2">
            {!editing && onOpenScan && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenScan();
                }}
                className="btn-transition rounded-lg bg-[#161B22] hover:bg-[#1C222B] border border-white/10 px-3 py-1.5 text-[13px] font-medium text-[#10B981] flex items-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Scan screenshot</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="btn-transition p-2 rounded-lg text-[#9BA5B4] hover:text-[#F4F6F8] hover:bg-[#161B22] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Segmented Type Toggle */}
          <div className="grid grid-cols-2 rounded-xl bg-[#161B22] p-1 border border-white/[0.08]">
            {(["expense", "income"] as const).map((t) => {
              const active = type === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleTypeSwitch(t)}
                  className={`btn-transition py-2.5 rounded-lg text-[14px] font-semibold cursor-pointer ${
                    active
                      ? t === "expense"
                        ? "bg-[#F43F5E]/20 text-[#F43F5E]"
                        : "bg-[#10B981]/20 text-[#10B981]"
                      : "text-[#9BA5B4] hover:text-[#F4F6F8]"
                  }`}
                >
                  {t === "expense" ? "Expense" : "Income"}
                </button>
              );
            })}
          </div>

          {/* Amount Input */}
          <div>
            <label htmlFor="entry-amount" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
              Amount (INR)
            </label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 font-display text-2xl font-bold text-[#9BA5B4]">
                ₹
              </span>
              <input
                id="entry-amount"
                type="text"
                inputMode="decimal"
                autoFocus
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0"
                className="w-full rounded-xl bg-[#161B22] border border-white/10 pl-10 pr-4 py-3.5 font-display text-2xl font-bold text-[#F4F6F8] placeholder-[#737F91] tabular-nums focus:outline-none focus:border-[#10B981]"
              />
            </div>
          </div>

          {/* Category Grid */}
          <div>
            <span className="block text-[13px] font-medium text-[#9BA5B4] mb-2">
              Category
            </span>
            <div className="grid grid-cols-2 gap-2">
              {filteredCategories.map((cat) => {
                const selected = cat.id === categoryId;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryId(cat.id)}
                    className={`btn-transition flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left text-[13px] font-medium cursor-pointer ${
                      selected
                        ? "bg-[#161B22] border-[#10B981] text-[#F4F6F8]"
                        : "bg-[#161B22]/50 border-white/[0.08] text-[#9BA5B4] hover:text-[#F4F6F8] hover:border-white/20"
                    }`}
                  >
                    <CategoryIcon
                      name={cat.icon}
                      className="w-4 h-4 shrink-0"
                      color={cat.color}
                    />
                    <span className="truncate">{cat.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date + Shortcuts */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="entry-date" className="text-[13px] font-medium text-[#9BA5B4]">
                Date
              </label>
              <div className="flex items-center gap-2 text-[13px]">
                <button
                  type="button"
                  onClick={() => setDate(todayISO())}
                  className="text-[#10B981] hover:underline cursor-pointer"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setDate(yesterdayISO())}
                  className="text-[#9BA5B4] hover:text-[#F4F6F8] cursor-pointer"
                >
                  Yesterday
                </button>
              </div>
            </div>
            <input
              id="entry-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-2.5 text-[15px] text-[#F4F6F8] tabular-nums focus:outline-none focus:border-[#10B981]"
            />
          </div>

          {/* Pay Cycle Attribution Control */}
          {showCycleControl && (
            <div className="space-y-2.5">
              <span className="block text-[13px] font-medium text-[#9BA5B4]">
                Counted in month
              </span>
              <div className="grid grid-cols-2 rounded-xl bg-[#161B22] p-1 border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => {
                    setUserTouchedCycle(true);
                    setAccountingMonth(calMonth);
                    setStartsCycle(false);
                  }}
                  className={`btn-transition py-2 rounded-lg text-[13px] font-medium cursor-pointer ${
                    !isCountedNextMonth
                      ? "bg-[#0F1217] text-[#F4F6F8]"
                      : "text-[#9BA5B4] hover:text-[#F4F6F8]"
                  }`}
                >
                  {formatYearMonthLabel(calMonth, true)}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUserTouchedCycle(true);
                    setAccountingMonth(nextMonth);
                    if (type === "income") {
                      setStartsCycle(true);
                    }
                  }}
                  className={`btn-transition py-2 rounded-lg text-[13px] font-medium cursor-pointer ${
                    isCountedNextMonth
                      ? "bg-[#0F1217] text-[#10B981]"
                      : "text-[#9BA5B4] hover:text-[#F4F6F8]"
                  }`}
                >
                  {formatYearMonthLabel(nextMonth, true)} (next)
                </button>
              </div>

              {type === "income" && isCountedNextMonth && (
                <label className="flex items-start gap-2.5 cursor-pointer select-none pt-0.5">
                  <input
                    type="checkbox"
                    checked={startsCycle}
                    onChange={(e) => {
                      setUserTouchedCycle(true);
                      setStartsCycle(e.target.checked);
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-white/20 bg-[#161B22] accent-[#10B981]"
                  />
                  <span className="text-[13px] text-[#9BA5B4]">
                    Start {formatYearMonthLabel(nextMonth)} pay cycle (expenses added after this entry default to {formatYearMonthLabel(nextMonth, true)})
                  </span>
                </label>
              )}
            </div>
          )}

          {/* Payment Method */}
          <div>
            <span className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
              Payment method (optional)
            </span>
            <div className="grid grid-cols-5 gap-1.5 rounded-xl bg-[#161B22] p-1 border border-white/[0.08]">
              {PAYMENT_METHODS.map((pm) => {
                const active = paymentMethod === pm;
                return (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setPaymentMethod(pm)}
                    className={`btn-transition py-2 rounded-lg text-[13px] font-medium cursor-pointer ${
                      active
                        ? "bg-[#0F1217] text-[#F4F6F8]"
                        : "text-[#9BA5B4] hover:text-[#F4F6F8]"
                    }`}
                  >
                    {pm}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setPaymentMethod(null)}
                className={`btn-transition py-2 rounded-lg text-[13px] font-medium cursor-pointer ${
                  paymentMethod === null
                    ? "bg-[#0F1217] text-[#F4F6F8]"
                    : "text-[#9BA5B4] hover:text-[#F4F6F8]"
                }`}
              >
                None
              </button>
            </div>
          </div>

          {/* Note */}
          <div>
            <label htmlFor="entry-note" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
              Note (optional)
            </label>
            <input
              id="entry-note"
              type="text"
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Merchant, description, or reference"
              className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-2.5 text-[15px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
            />
          </div>

          {error && (
            <p className="text-[13px] text-[#F43F5E]" role="alert">
              {error}
            </p>
          )}

          <div className="pt-2 pb-[env(safe-area-inset-bottom)] flex items-center gap-3">
            {editing && (
              <button
                type="button"
                disabled={deleting || saving}
                onClick={handleDelete}
                className="btn-transition rounded-xl bg-[#F43F5E]/15 hover:bg-[#F43F5E]/25 text-[#F43F5E] font-medium text-[15px] px-4 py-3 flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>{deleting ? "Deleting..." : "Delete"}</span>
              </button>
            )}
            <button
              type="submit"
              disabled={saving || deleting}
              className="btn-transition flex-1 rounded-xl bg-[#10B981] hover:bg-[#0EA572] disabled:opacity-60 text-[#04140E] font-semibold text-[15px] py-3 px-4 cursor-pointer"
            >
              {saving ? "Saving..." : editing ? "Save changes" : "Save entry"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
