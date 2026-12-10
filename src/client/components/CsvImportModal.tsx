import { useState, type ChangeEvent } from "react";
import { Upload, X } from "lucide-react";
import { formatDisplayDate, formatINR } from "../../shared/format.ts";
import { api, ApiError, parseCsvTransactions, type ParsedCsvRow } from "../lib/api.ts";

interface CsvImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

export function CsvImportModal({ open, onClose, onImported }: CsvImportModalProps) {
  const [rows, setRows] = useState<ParsedCsvRow[]>([]);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [importing, setImporting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  if (!open) return null;

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setSubmitError("");
    const text = await file.text();
    const parsed = parseCsvTransactions(text);
    setRows(parsed.rows);
    setParseErrors(parsed.errors);
  }

  async function handleImport() {
    if (rows.length === 0) return;
    setImporting(true);
    setSubmitError("");
    try {
      await api.transactions.importRows(
        rows.slice(0, 1000).map((r) => ({
          date: r.date,
          accountingMonth: r.accountingMonth,
          type: r.type,
          category: r.category,
          amountPaise: r.amountPaise,
          paymentMethod: r.paymentMethod,
          note: r.note,
        })),
      );
      setRows([]);
      setParseErrors([]);
      setFileName("");
      onImported();
      onClose();
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "Import failed.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Import transactions from CSV"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="surface-panel rounded-2xl w-full max-w-2xl max-h-[88dvh] flex flex-col">
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="font-display text-[18px] font-bold text-[#F4F6F8]">
            Import CSV
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="btn-transition p-2 rounded-lg text-[#9BA5B4] hover:text-[#F4F6F8] hover:bg-[#161B22] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          <p className="text-[15px] text-[#9BA5B4]">
            Upload a CSV file with columns <code className="text-[#F4F6F8]">date</code>,{" "}
            <code className="text-[#F4F6F8]">type</code> (income or expense),{" "}
            <code className="text-[#F4F6F8]">category</code>,{" "}
            <code className="text-[#F4F6F8]">amount_inr</code>, plus optional{" "}
            <code className="text-[#F4F6F8]">payment_method</code> and{" "}
            <code className="text-[#F4F6F8]">note</code>. Unrecognized categories are created automatically.
          </p>

          <label className="block rounded-xl border border-dashed border-white/20 hover:border-[#10B981] bg-[#161B22]/60 p-6 text-center cursor-pointer btn-transition">
            <Upload className="w-6 h-6 text-[#10B981] mx-auto mb-2" />
            <span className="block text-[15px] font-medium text-[#F4F6F8]">
              {fileName || "Choose a CSV file"}
            </span>
            <span className="block text-[13px] text-[#737F91] mt-1">
              Supports YYYY-MM-DD or DD/MM/YYYY dates, up to 1,000 rows per batch
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChange}
              className="sr-only"
            />
          </label>

          {parseErrors.length > 0 && (
            <div className="rounded-xl bg-[#F43F5E]/10 border border-[#F43F5E]/25 p-4 space-y-1">
              <p className="text-[13px] font-semibold text-[#F43F5E]">
                Skipped {parseErrors.length} invalid row{parseErrors.length === 1 ? "" : "s"}
              </p>
              {parseErrors.slice(0, 5).map((err, idx) => (
                <p key={idx} className="text-[13px] text-[#9BA5B4]">
                  {err}
                </p>
              ))}
            </div>
          )}

          {rows.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[13px] font-medium text-[#9BA5B4]">
                  Ready to import {Math.min(rows.length, 1000)} row{rows.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="border border-white/[0.08] rounded-xl overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-[#161B22] text-[#9BA5B4]">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Date</th>
                      <th className="py-2.5 px-3 font-medium">Type</th>
                      <th className="py-2.5 px-3 font-medium">Category</th>
                      <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                      <th className="py-2.5 px-3 font-medium">Method</th>
                      <th className="py-2.5 px-3 font-medium">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {rows.slice(0, 8).map((r) => (
                      <tr key={r.lineNumber}>
                        <td className="py-2 px-3 tabular-nums text-[#9BA5B4] whitespace-nowrap">
                          {formatDisplayDate(r.date)}
                        </td>
                        <td
                          className={`py-2 px-3 font-medium ${
                            r.type === "income" ? "text-[#10B981]" : "text-[#F43F5E]"
                          }`}
                        >
                          {r.type === "income" ? "Income" : "Expense"}
                        </td>
                        <td className="py-2 px-3 text-[#F4F6F8]">{r.category}</td>
                        <td className="py-2 px-3 text-right tabular-nums text-[#F4F6F8]">
                          {formatINR(r.amountPaise)}
                        </td>
                        <td className="py-2 px-3 text-[#9BA5B4]">
                          {r.paymentMethod ?? "None"}
                        </td>
                        <td className="py-2 px-3 text-[#9BA5B4] max-w-[160px] truncate">
                          {r.note}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rows.length > 8 && (
                <p className="mt-2 text-[13px] text-[#737F91]">
                  Showing first 8 of {rows.length} parsed rows.
                </p>
              )}
            </div>
          )}

          {submitError && (
            <p className="text-[13px] text-[#F43F5E]" role="alert">
              {submitError}
            </p>
          )}
        </div>

        <div className="px-6 py-4 border-t border-white/[0.08] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="btn-transition rounded-xl bg-[#161B22] hover:bg-[#1C222B] text-[#F4F6F8] text-[14px] font-medium px-4 py-2.5 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={rows.length === 0 || importing}
            onClick={handleImport}
            className="btn-transition rounded-xl bg-[#10B981] hover:bg-[#0EA572] disabled:opacity-40 text-[#04140E] font-semibold text-[14px] px-5 py-2.5 cursor-pointer"
          >
            {importing ? "Importing..." : `Import ${rows.length || ""} entries`}
          </button>
        </div>
      </div>
    </div>
  );
}
