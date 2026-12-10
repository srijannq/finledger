import { useEffect, useState, type DragEvent, type FormEvent } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  Plus,
  RotateCcw,
  Upload,
  X,
} from "lucide-react";
import {
  formatINR,
  paiseToRupeeInput,
  parseINRToPaise,
} from "../../shared/format.ts";
import {
  formatYearMonthLabel,
  isLateInMonth,
  nextYearMonth,
} from "../../shared/periods.ts";
import type {
  Category,
  CycleAnchor,
  ExtractedTransactionDraft,
  PaymentMethod,
  ScanScreenshotResponse,
  Transaction,
} from "../../shared/types.ts";
import { api, ApiError } from "../lib/api.ts";
import { CATEGORY_COLOR_SWATCHES } from "../lib/icons.tsx";
import { compressScreenshotToDataUrl } from "../lib/imageUtils.ts";

interface ScanSheetProps {
  open: boolean;
  categories: Category[];
  cycleAnchors: CycleAnchor[];
  onClose: () => void;
  onSaved: (transactions: Transaction[]) => void;
  onCategoriesChanged: () => Promise<void>;
}

interface EditableDraftRow extends ExtractedTransactionDraft {
  included: boolean;
  amountInput: string;
  rememberMerchant: boolean;
  creatingCat: boolean;
  newCatName: string;
  newCatColor: string;
}

const PAYMENT_METHODS: PaymentMethod[] = ["UPI", "Card", "Bank", "Cash"];

export function ScanSheet({
  open,
  categories,
  cycleAnchors,
  onClose,
  onSaved,
  onCategoriesChanged,
}: ScanSheetProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScanScreenshotResponse | null>(null);
  const [rows, setRows] = useState<EditableDraftRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);

  function resetState() {
    setPreviewUrl(null);
    setScanning(false);
    setScanResult(null);
    setRows([]);
    setSaving(false);
    setError("");
  }

  useEffect(() => {
    if (!open) {
      resetState();
    }
  }, [open]);

  async function processFile(file: File) {
    setError("");
    setScanning(true);
    setScanResult(null);
    setRows([]);

    try {
      const dataUrl = await compressScreenshotToDataUrl(file);
      setPreviewUrl(dataUrl);
      const res = await api.scan.extract(dataUrl);
      setScanResult(res);

      if (res.items.length === 0) {
        setError(
          "No completed transactions were found in this screenshot. Try cropping closer to the receipt or statement table.",
        );
      } else {
        setRows(
          res.items.map((item) => ({
            ...item,
            included: true,
            amountInput: paiseToRupeeInput(item.amountPaise),
            rememberMerchant: item.rememberByDefault,
            creatingCat: false,
            newCatName: "",
            newCatColor: CATEGORY_COLOR_SWATCHES[0],
          })),
        );
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Failed to scan screenshot.",
      );
    } finally {
      setScanning(false);
    }
  }

  // Support Ctrl+V image paste on desktop while ScanSheet is open
  useEffect(() => {
    if (!open) return;
    function handlePaste(e: ClipboardEvent) {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            processFile(file);
            break;
          }
        }
      }
    }
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [open]);

  if (!open) return null;

  function updateRow(tempId: string, patch: Partial<EditableDraftRow>) {
    setRows((prev) =>
      prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r)),
    );
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  }

  async function handleCreateInlineCategory(row: EditableDraftRow) {
    const trimmed = row.newCatName.trim();
    if (!trimmed) return;
    setError("");
    try {
      const res = await api.categories.create({
        name: trimmed,
        type: row.type,
        color: row.newCatColor,
        icon: "Tag",
      });
      await onCategoriesChanged();
      updateRow(row.tempId, {
        categoryId: res.category.id,
        creatingCat: false,
        newCatName: "",
        categorySource: "learned",
        categoryConfidence: "high",
        categoryReason: "Assigned to your new category",
      });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to create category.",
      );
    }
  }

  const includedRows = rows.filter((r) => r.included);
  const hasMissingCategories = includedRows.some((r) => !r.categoryId);
  const hasInvalidAmount = includedRows.some((r) => !parseINRToPaise(r.amountInput));

  async function handleConfirmSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (includedRows.length === 0) {
      setError("Select at least one transaction to add.");
      return;
    }
    if (hasMissingCategories) {
      setError("Choose or create a category for every selected entry.");
      return;
    }
    if (hasInvalidAmount) {
      setError("Every selected entry needs a valid amount greater than ₹0.");
      return;
    }

    setSaving(true);
    try {
      const payload = includedRows.map((r) => ({
        type: r.type,
        amountPaise: parseINRToPaise(r.amountInput)!,
        categoryId: r.categoryId!,
        date: r.date,
        accountingMonth: r.accountingMonth,
        startsCycle: r.type === "income" ? r.startsCycle : false,
        note: r.note,
        paymentMethod: r.paymentMethod,
        rememberMerchant: r.rememberMerchant,
        vendor: r.vendor,
        upiId: r.upiId,
      }));
      const res = await api.scan.confirm(payload);
      onSaved(res.transactions);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save entries.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/75 backdrop-blur-xs md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scan payment screenshot"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="surface-panel rounded-t-2xl md:rounded-2xl w-full md:max-w-2xl max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Camera className="w-5 h-5 text-[#10B981]" />
            <h2 className="font-display text-[18px] font-bold text-[#F4F6F8]">
              Scan screenshot
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {(scanResult || previewUrl) && !scanning && (
              <button
                type="button"
                onClick={resetState}
                className="btn-transition rounded-lg bg-[#161B22] hover:bg-[#1C222B] px-3 py-1.5 text-[13px] font-medium text-[#9BA5B4] hover:text-[#F4F6F8] flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Scan another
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

        {/* Body */}
        <form onSubmit={handleConfirmSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {!previewUrl && !scanning && (
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={`btn-transition block rounded-2xl border border-dashed p-8 text-center cursor-pointer ${
                dragging
                  ? "border-[#10B981] bg-[#10B981]/10"
                  : "border-white/20 hover:border-[#10B981] bg-[#161B22]/60"
              }`}
            >
              <Upload className="w-7 h-7 text-[#10B981] mx-auto mb-3" />
              <span className="block font-display text-[16px] font-bold text-[#F4F6F8]">
                Upload UPI or bank statement screenshot
              </span>
              <span className="block text-[13px] text-[#9BA5B4] mt-1.5">
                Supports GPay, PhonePe, Paytm, CRED, and bank statement tables (PNG, JPG, WebP). You can also paste an image with Ctrl+V.
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) processFile(file);
                }}
                className="sr-only"
              />
            </label>
          )}

          {previewUrl && (
            <div className="flex items-center gap-4 rounded-xl bg-[#161B22]/60 border border-white/[0.08] p-3">
              <img
                src={previewUrl}
                alt="Uploaded screenshot preview"
                className="w-16 h-16 object-cover rounded-lg border border-white/10 shrink-0"
              />
              <div className="min-w-0 flex-1">
                {scanning ? (
                  <>
                    <p className="text-[15px] font-medium text-[#F4F6F8]">
                      Extracting transactions and matching categories...
                    </p>
                    <p className="text-[13px] text-[#9BA5B4] mt-0.5">
                      Reading amounts, dates, and vendor details
                    </p>
                  </>
                ) : scanResult ? (
                  <>
                    <p className="text-[15px] font-medium text-[#F4F6F8]">
                      Found {rows.length} {rows.length === 1 ? "entry" : "entries"}
                    </p>
                    <p className="text-[13px] text-[#9BA5B4] mt-0.5">
                      {scanResult.documentType === "upi_receipt"
                        ? "UPI receipt"
                        : scanResult.documentType === "bank_statement"
                          ? "Bank statement"
                          : scanResult.documentType === "invoice"
                            ? "Invoice"
                            : "Payment screenshot"}{" "}
                      · Review and confirm categories below
                    </p>
                  </>
                ) : (
                  <p className="text-[14px] text-[#9BA5B4]">Screenshot uploaded</p>
                )}
              </div>
            </div>
          )}

          {scanResult && scanResult.warnings.length > 0 && (
            <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/25 px-4 py-3 text-[13px] text-[#F59E0B] space-y-1">
              {scanResult.warnings.map((w, idx) => (
                <p key={idx}>{w}</p>
              ))}
            </div>
          )}

          {rows.length > 0 && (
            <div className="divide-y divide-white/[0.08]">
              {rows.map((row, idx) => {
                const matchingCategories = categories.filter(
                  (c) => c.type === row.type,
                );
                const selectedCat = matchingCategories.find(
                  (c) => c.id === row.categoryId,
                );
                const calMonth = row.date.slice(0, 7);
                const nextMonth = nextYearMonth(calMonth);
                const hasAnchorForNext = cycleAnchors.some(
                  (a) => a.accountingMonth === nextMonth && a.date <= row.date,
                );
                const showCyclePicker =
                  row.type === "income" ||
                  isLateInMonth(row.date) ||
                  row.accountingMonth !== calMonth ||
                  hasAnchorForNext;
                const needsCategory = row.included && !row.categoryId;

                return (
                  <div
                    key={row.tempId}
                    className={`py-5 first:pt-1 last:pb-1 space-y-3.5 ${
                      !row.included ? "opacity-45" : ""
                    }`}
                  >
                    {/* Row Header: Checkbox + Type Switch + Amount */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="flex items-center gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={row.included}
                          onChange={(e) =>
                            updateRow(row.tempId, { included: e.target.checked })
                          }
                          className="h-4 w-4 rounded border-white/20 bg-[#161B22] accent-[#10B981]"
                        />
                        <span className="text-[14px] font-semibold text-[#F4F6F8] truncate max-w-[200px] sm:max-w-xs">
                          {row.vendor || `Entry ${idx + 1}`}
                        </span>
                      </label>

                      <div className="flex items-center gap-2">
                        <div className="inline-flex rounded-lg bg-[#161B22] p-0.5 border border-white/[0.08]">
                          {(["expense", "income"] as const).map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => {
                                const firstCat = categories.find((c) => c.type === t);
                                updateRow(row.tempId, {
                                  type: t,
                                  categoryId:
                                    row.type === t
                                      ? row.categoryId
                                      : firstCat?.id ?? null,
                                });
                              }}
                              className={`btn-transition px-2.5 py-1 rounded-md text-[13px] font-medium cursor-pointer ${
                                row.type === t
                                  ? t === "expense"
                                    ? "bg-[#F43F5E]/20 text-[#F43F5E]"
                                    : "bg-[#10B981]/20 text-[#10B981]"
                                  : "text-[#9BA5B4]"
                              }`}
                            >
                              {t === "expense" ? "Expense" : "Income"}
                            </button>
                          ))}
                        </div>

                        <div className="relative w-32">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[14px] text-[#9BA5B4]">
                            ₹
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label="Amount in INR"
                            value={row.amountInput}
                            onChange={(e) =>
                              updateRow(row.tempId, { amountInput: e.target.value })
                            }
                            className="w-full rounded-lg bg-[#161B22] border border-white/10 pl-7 pr-2.5 py-1.5 text-[15px] font-display font-bold text-[#F4F6F8] tabular-nums text-right focus:outline-none focus:border-[#10B981]"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Possible Duplicate Warning */}
                    {row.possibleDuplicate && (
                      <div className="flex items-center gap-2 text-[13px] text-[#F59E0B]">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          A {row.type} of{" "}
                          {formatINR(parseINRToPaise(row.amountInput) ?? row.amountPaise)}{" "}
                          already exists on {row.date}. Uncheck above to skip if duplicate.
                        </span>
                      </div>
                    )}

                    {/* Category Selector + Reason + Inline Create */}
                    <div className="space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                        <label
                          htmlFor={`scan-cat-${row.tempId}`}
                          className={`text-[13px] font-medium ${
                            needsCategory
                              ? "text-[#F59E0B]"
                              : row.categoryConfidence === "medium"
                                ? "text-[#F59E0B]"
                                : "text-[#9BA5B4]"
                          }`}
                        >
                          {needsCategory
                            ? "Needs category (please select or add below)"
                            : row.categoryReason}
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            updateRow(row.tempId, { creatingCat: !row.creatingCat })
                          }
                          className="btn-transition self-start text-[13px] font-medium text-[#10B981] hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {row.creatingCat ? "Cancel new category" : "New category"}
                        </button>
                      </div>

                      <select
                        id={`scan-cat-${row.tempId}`}
                        value={row.categoryId ?? ""}
                        onChange={(e) =>
                          updateRow(row.tempId, {
                            categoryId: e.target.value || null,
                            categoryReason: e.target.value
                              ? "Selected by you"
                              : "Please select a category",
                            categoryConfidence: e.target.value ? "high" : "none",
                          })
                        }
                        className={`w-full rounded-xl bg-[#161B22] border px-3.5 py-2.5 text-[14px] text-[#F4F6F8] focus:outline-none focus:border-[#10B981] ${
                          needsCategory ? "border-[#F59E0B]" : "border-white/10"
                        }`}
                      >
                        <option value="">-- Select category --</option>
                        {matchingCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>

                      {row.creatingCat && (
                        <div className="rounded-xl bg-[#161B22] border border-white/10 p-3 space-y-2.5">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={row.newCatName}
                              onChange={(e) =>
                                updateRow(row.tempId, { newCatName: e.target.value })
                              }
                              placeholder={`New ${row.type} category name`}
                              className="flex-1 rounded-lg bg-[#0F1217] border border-white/10 px-3 py-1.5 text-[13px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
                            />
                            <button
                              type="button"
                              onClick={() => handleCreateInlineCategory(row)}
                              className="btn-transition rounded-lg bg-[#10B981] hover:bg-[#0EA572] px-3 py-1.5 text-[13px] font-semibold text-[#04140E] flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Add
                            </button>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {CATEGORY_COLOR_SWATCHES.slice(0, 10).map((sw) => (
                              <button
                                key={sw}
                                type="button"
                                aria-label={`Color ${sw}`}
                                onClick={() =>
                                  updateRow(row.tempId, { newCatColor: sw })
                                }
                                className={`w-5 h-5 rounded-full cursor-pointer ${
                                  row.newCatColor === sw
                                    ? "ring-2 ring-white ring-offset-1 ring-offset-[#161B22]"
                                    : ""
                                }`}
                                style={{ backgroundColor: sw }}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Date, Method & Note */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-4">
                        <input
                          type="date"
                          aria-label="Date"
                          value={row.date}
                          onChange={(e) =>
                            updateRow(row.tempId, { date: e.target.value })
                          }
                          className="w-full rounded-xl bg-[#161B22] border border-white/10 px-3 py-2 text-[13px] text-[#F4F6F8] tabular-nums focus:outline-none focus:border-[#10B981]"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <select
                          aria-label="Payment method"
                          value={row.paymentMethod ?? ""}
                          onChange={(e) =>
                            updateRow(row.tempId, {
                              paymentMethod:
                                (e.target.value as PaymentMethod) || null,
                            })
                          }
                          className="w-full rounded-xl bg-[#161B22] border border-white/10 px-3 py-2 text-[13px] text-[#F4F6F8] focus:outline-none focus:border-[#10B981]"
                        >
                          <option value="">Method: None</option>
                          {PAYMENT_METHODS.map((pm) => (
                            <option key={pm} value={pm}>
                              {pm}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-5">
                        <input
                          type="text"
                          aria-label="Note"
                          value={row.note}
                          onChange={(e) =>
                            updateRow(row.tempId, { note: e.target.value })
                          }
                          placeholder="Note or merchant"
                          className="w-full rounded-xl bg-[#161B22] border border-white/10 px-3 py-2 text-[13px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
                        />
                      </div>
                    </div>

                    {/* Optional Pay-Cycle Control */}
                    {showCyclePicker && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                        <span className="text-[#9BA5B4]">Counted in month:</span>
                        <div className="inline-flex rounded-lg bg-[#161B22] p-0.5 border border-white/[0.08]">
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(row.tempId, {
                                accountingMonth: calMonth,
                                startsCycle: false,
                              })
                            }
                            className={`btn-transition px-2.5 py-1 rounded-md cursor-pointer ${
                              row.accountingMonth === calMonth
                                ? "bg-[#0F1217] text-[#F4F6F8]"
                                : "text-[#9BA5B4]"
                            }`}
                          >
                            {formatYearMonthLabel(calMonth, true)}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(row.tempId, {
                                accountingMonth: nextMonth,
                                startsCycle: row.type === "income",
                              })
                            }
                            className={`btn-transition px-2.5 py-1 rounded-md cursor-pointer ${
                              row.accountingMonth === nextMonth
                                ? "bg-[#0F1217] text-[#10B981]"
                                : "text-[#9BA5B4]"
                            }`}
                          >
                            {formatYearMonthLabel(nextMonth, true)} (next)
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Remember Vendor Rule Toggle */}
                    {row.vendor && (
                      <label className="flex items-center gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={row.rememberMerchant}
                          onChange={(e) =>
                            updateRow(row.tempId, {
                              rememberMerchant: e.target.checked,
                            })
                          }
                          className="h-4 w-4 rounded border-white/20 bg-[#161B22] accent-[#10B981]"
                        />
                        <span className="text-[13px] text-[#9BA5B4]">
                          Remember &ldquo;{row.vendor}&rdquo;
                          {selectedCat ? ` as ${selectedCat.name}` : ""} for future scans
                        </span>
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {error && (
            <p className="text-[13px] text-[#F43F5E]" role="alert">
              {error}
            </p>
          )}

          {rows.length > 0 && (
            <div className="pt-2 pb-[env(safe-area-inset-bottom)] flex items-center justify-end gap-3 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={onClose}
                className="btn-transition rounded-xl bg-[#161B22] hover:bg-[#1C222B] px-4 py-2.5 text-[14px] font-medium text-[#F4F6F8] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  saving ||
                  includedRows.length === 0 ||
                  hasMissingCategories ||
                  hasInvalidAmount
                }
                className="btn-transition rounded-xl bg-[#10B981] hover:bg-[#0EA572] disabled:opacity-45 disabled:cursor-not-allowed text-[#04140E] font-semibold text-[14px] px-5 py-2.5 cursor-pointer"
              >
                {saving
                  ? "Saving..."
                  : includedRows.length === 1
                    ? "Add to ledger"
                    : `Add ${includedRows.length} entries to ledger`}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
