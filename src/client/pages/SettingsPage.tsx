import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Check, Copy, Download, KeyRound, Loader2, LogOut, Pencil, Plus, Trash2, Upload } from "lucide-react";
import type { Category, EntryType, FiscalYearMode, MerchantRule } from "../../shared/types.ts";
import { CsvImportModal } from "../components/CsvImportModal.tsx";
import { api, ApiError, isAbortError } from "../lib/api.ts";
import {
  CATEGORY_COLOR_SWATCHES,
  CATEGORY_ICON_NAMES,
  CategoryIcon,
} from "../lib/icons.tsx";

interface SettingsPageProps {
  fiscalYearMode: FiscalYearMode;
  categories: Category[];
  onLoadingChange?: (loading: boolean) => void;
  onChangeFiscalYearMode: (mode: FiscalYearMode) => Promise<void>;
  onCategoriesChanged: () => void;
  onDataMutated: () => void;
  onLoggedOut: () => void;
}

export function SettingsPage({
  fiscalYearMode,
  categories,
  onLoadingChange,
  onChangeFiscalYearMode,
  onCategoriesChanged,
  onDataMutated,
  onLoggedOut,
}: SettingsPageProps) {
  const [catTypeTab, setCatTypeTab] = useState<EntryType>("expense");
  const [catName, setCatName] = useState("");
  const [catColor, setCatColor] = useState(CATEGORY_COLOR_SWATCHES[0]);
  const [catIcon, setCatIcon] = useState("Tag");
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catError, setCatError] = useState("");
  const [savingCat, setSavingCat] = useState(false);

  const [reassignSource, setReassignSource] = useState<Category | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState("");

  const [importOpen, setImportOpen] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwMsg, setPwMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [savingPw, setSavingPw] = useState(false);

  const [newRecoveryCode, setNewRecoveryCode] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);
  const [regenLoading, setRegenLoading] = useState(false);

  const [vendorRules, setVendorRules] = useState<MerchantRule[]>([]);
  const [vendorRulesLoading, setVendorRulesLoading] = useState(true);
  const [savingMode, setSavingMode] = useState(false);

  useEffect(() => {
    onLoadingChange?.(vendorRulesLoading || savingMode);
  }, [vendorRulesLoading, savingMode, onLoadingChange]);

  useEffect(() => {
    return () => {
      onLoadingChange?.(false);
    };
  }, [onLoadingChange]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setVendorRulesLoading(true);

    api.scan
      .rules(controller.signal)
      .then((res) => {
        if (!cancelled) {
          setVendorRules(res.rules);
          setVendorRulesLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled && !isAbortError(err)) {
          setVendorRules([]);
          setVendorRulesLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  const loadVendorRules = useCallback(async () => {
    setVendorRulesLoading(true);
    try {
      const res = await api.scan.rules();
      setVendorRules(res.rules);
    } catch {
      setVendorRules([]);
    } finally {
      setVendorRulesLoading(false);
    }
  }, []);

  async function handleSelectFiscalMode(nextMode: FiscalYearMode) {
    if (nextMode === fiscalYearMode || savingMode) return;
    setSavingMode(true);
    try {
      await onChangeFiscalYearMode(nextMode);
    } finally {
      setSavingMode(false);
    }
  }

  async function handleDeleteVendorRule(id: string) {
    await api.scan.deleteRule(id);
    await loadVendorRules();
  }

  const visibleCategories = categories.filter((c) => c.type === catTypeTab);

  function startEditCategory(cat: Category) {
    setEditingCat(cat);
    setCatTypeTab(cat.type);
    setCatName(cat.name);
    setCatColor(cat.color);
    setCatIcon(cat.icon);
    setCatError("");
  }

  function resetCategoryForm() {
    setEditingCat(null);
    setCatName("");
    setCatColor(CATEGORY_COLOR_SWATCHES[0]);
    setCatIcon("Tag");
    setCatError("");
  }

  async function handleSaveCategory(e: FormEvent) {
    e.preventDefault();
    setCatError("");
    if (!catName.trim()) {
      setCatError("Enter a category name.");
      return;
    }
    setSavingCat(true);
    try {
      if (editingCat) {
        await api.categories.update(editingCat.id, {
          name: catName.trim(),
          color: catColor,
          icon: catIcon,
        });
      } else {
        await api.categories.create({
          name: catName.trim(),
          type: catTypeTab,
          color: catColor,
          icon: catIcon,
        });
      }
      resetCategoryForm();
      onCategoriesChanged();
      onDataMutated();
    } catch (err) {
      setCatError(err instanceof ApiError ? err.message : "Failed to save category.");
    } finally {
      setSavingCat(false);
    }
  }

  async function handleDeleteCategory(cat: Category) {
    setCatError("");
    try {
      await api.categories.delete(cat.id);
      if (editingCat?.id === cat.id) resetCategoryForm();
      onCategoriesChanged();
      onDataMutated();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.data?.requiresReassign) {
        const alternatives = categories.filter(
          (c) => c.type === cat.type && c.id !== cat.id,
        );
        if (alternatives.length === 0) {
          setCatError("Create another category of this type before deleting the last one.");
          return;
        }
        setReassignSource(cat);
        setReassignTargetId(alternatives[0].id);
      } else {
        setCatError(err instanceof ApiError ? err.message : "Failed to delete category.");
      }
    }
  }

  async function confirmReassignDelete() {
    if (!reassignSource || !reassignTargetId) return;
    await api.categories.delete(reassignSource.id, reassignTargetId);
    setReassignSource(null);
    setReassignTargetId("");
    onCategoriesChanged();
    onDataMutated();
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword.length < 8) {
      setPwMsg({ type: "err", text: "New password must be at least 8 characters." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ type: "err", text: "New passwords do not match." });
      return;
    }
    setSavingPw(true);
    try {
      await api.auth.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwMsg({ type: "ok", text: "Password updated and active sessions refreshed." });
    } catch (err) {
      setPwMsg({
        type: "err",
        text: err instanceof ApiError ? err.message : "Failed to update password.",
      });
    } finally {
      setSavingPw(false);
    }
  }

  async function handleRegenerateCode() {
    setRegenLoading(true);
    try {
      const res = await api.auth.regenerateRecovery();
      setNewRecoveryCode(res.recoveryCode);
      setCopiedCode(false);
    } finally {
      setRegenLoading(false);
    }
  }

  async function handleCopyCode() {
    if (!newRecoveryCode) return;
    await navigator.clipboard.writeText(newRecoveryCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  }

  async function handleLogout() {
    await api.auth.logout();
    onLoggedOut();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F6F8]">
          Settings
        </h1>
        <p className="text-[13px] text-[#9BA5B4] mt-1">
          Configure fiscal year grouping, custom categories, backups, and security
        </p>
      </div>

      {/* Fiscal Year Mode */}
      <section className="surface-panel rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-[18px] font-bold text-[#F4F6F8]">
            Year & quarter grouping
          </h2>
          <p className="text-[14px] text-[#9BA5B4] mt-1">
            Switch between Calendar Year (Jan to Dec) and Indian Financial Year (Apr to Mar).
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          {savingMode && (
            <Loader2 className="w-4 h-4 animate-spin text-[#10B981]" aria-label="Updating mode" />
          )}
          <div className="inline-flex rounded-xl bg-[#161B22] p-1 border border-white/[0.08]">
            {(
              [
                { id: "calendar", label: "Calendar (Jan to Dec)" },
                { id: "india_fy", label: "Indian FY (Apr to Mar)" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={savingMode}
                onClick={() => handleSelectFiscalMode(opt.id)}
                className={`btn-transition px-3.5 py-2 rounded-lg text-[13px] font-medium cursor-pointer disabled:opacity-60 ${
                  fiscalYearMode === opt.id
                    ? "bg-[#0F1217] text-[#F4F6F8]"
                    : "text-[#9BA5B4] hover:text-[#F4F6F8]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Custom Categories */}
      <section className="surface-panel rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-[18px] font-bold text-[#F4F6F8]">
              Categories
            </h2>
            <p className="text-[13px] text-[#9BA5B4] mt-0.5">
              Customize your expense and income categories.
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-[#161B22] p-1 border border-white/[0.08]">
            {(["expense", "income"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setCatTypeTab(t);
                  resetCategoryForm();
                }}
                className={`btn-transition px-3.5 py-1.5 rounded-lg text-[13px] font-medium capitalize cursor-pointer ${
                  catTypeTab === t
                    ? "bg-[#0F1217] text-[#F4F6F8]"
                    : "text-[#9BA5B4] hover:text-[#F4F6F8]"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* Category Create/Edit Form */}
        <form onSubmit={handleSaveCategory} className="rounded-xl bg-[#161B22]/70 p-4 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder={editingCat ? "Edit category name" : `New ${catTypeTab} category name`}
              className="flex-1 rounded-xl bg-[#0F1217] border border-white/10 px-4 py-2.5 text-[14px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
            />
            <div className="flex items-center gap-2">
              {editingCat && (
                <button
                  type="button"
                  onClick={resetCategoryForm}
                  className="btn-transition rounded-xl bg-[#0F1217] border border-white/10 px-3.5 py-2.5 text-[13px] font-medium text-[#9BA5B4] cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={savingCat}
                className="btn-transition rounded-xl bg-[#10B981] hover:bg-[#0EA572] text-[#04140E] font-semibold text-[13px] px-4 py-2.5 flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                {editingCat ? "Update category" : "Add category"}
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORY_COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Color ${swatch}`}
                  onClick={() => setCatColor(swatch)}
                  className={`w-6 h-6 rounded-full cursor-pointer ${
                    catColor === swatch ? "ring-2 ring-white ring-offset-2 ring-offset-[#161B22]" : ""
                  }`}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:border-l sm:border-white/[0.08] sm:pl-4">
              {CATEGORY_ICON_NAMES.slice(0, 14).map((iconName) => (
                <button
                  key={iconName}
                  type="button"
                  aria-label={`Icon ${iconName}`}
                  onClick={() => setCatIcon(iconName)}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                    catIcon === iconName
                      ? "bg-[#0F1217] border border-[#10B981]"
                      : "hover:bg-[#0F1217]/60"
                  }`}
                >
                  <CategoryIcon name={iconName} className="w-4 h-4" color={catColor} />
                </button>
              ))}
            </div>
          </div>

          {catError && (
            <p className="text-[13px] text-[#F43F5E]" role="alert">
              {catError}
            </p>
          )}
        </form>

        {/* Reassign confirmation */}
        {reassignSource && (
          <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-[13px] text-[#F4F6F8]">
              Move entries from <span className="font-semibold">{reassignSource.name}</span> to:
            </p>
            <div className="flex items-center gap-2">
              <select
                value={reassignTargetId}
                onChange={(e) => setReassignTargetId(e.target.value)}
                className="rounded-lg bg-[#0F1217] border border-white/10 px-3 py-1.5 text-[13px] text-[#F4F6F8]"
              >
                {categories
                  .filter((c) => c.type === reassignSource.type && c.id !== reassignSource.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={confirmReassignDelete}
                className="rounded-lg bg-[#F43F5E] px-3 py-1.5 text-[13px] font-semibold text-white cursor-pointer"
              >
                Move & delete
              </button>
              <button
                type="button"
                onClick={() => setReassignSource(null)}
                className="rounded-lg bg-[#161B22] px-3 py-1.5 text-[13px] text-[#9BA5B4] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {visibleCategories.map((cat) => (
            <div
              key={cat.id}
              className="rounded-xl bg-[#161B22]/50 border border-white/[0.06] px-3.5 py-2.5 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CategoryIcon name={cat.icon} className="w-4 h-4 shrink-0" color={cat.color} />
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-[#F4F6F8] truncate">
                    {cat.name}
                  </p>
                  <p className="text-[13px] text-[#737F91] tabular-nums">
                    {cat.transactionCount ?? 0} entries
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label={`Edit ${cat.name}`}
                  onClick={() => startEditCategory(cat)}
                  className="p-1.5 rounded-lg text-[#9BA5B4] hover:text-[#F4F6F8] hover:bg-[#161B22] cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${cat.name}`}
                  onClick={() => handleDeleteCategory(cat)}
                  className="p-1.5 rounded-lg text-[#737F91] hover:text-[#F43F5E] hover:bg-[#161B22] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Learned Vendor Rules */}
      <section className="surface-panel rounded-2xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-[18px] font-bold text-[#F4F6F8]">
            Learned vendor rules
          </h2>
          <p className="text-[13px] text-[#9BA5B4] mt-0.5">
            Merchants remembered from screenshot scans for automatic categorization.
          </p>
        </div>

        {vendorRulesLoading ? (
          <div className="divide-y divide-white/[0.06]" aria-busy="true" aria-label="Loading vendor rules">
            {Array.from({ length: 3 }, (_, idx) => (
              <div key={idx} className="py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 flex-1">
                  <span className="w-4 h-4 rounded skeleton-shimmer shrink-0" />
                  <div className="space-y-1.5 flex-1 max-w-[200px]">
                    <div className="h-4 w-32 rounded skeleton-shimmer" />
                    <div className="h-3.5 w-24 rounded skeleton-shimmer" />
                  </div>
                </div>
                <div className="w-6 h-6 rounded-lg skeleton-shimmer shrink-0" />
              </div>
            ))}
          </div>
        ) : vendorRules.length === 0 ? (
          <p className="content-reveal text-[14px] text-[#737F91]">
            No vendor rules saved yet. Confirm a vendor during screenshot scanning to save one.
          </p>
        ) : (
          <div className="content-reveal divide-y divide-white/[0.06]">
            {vendorRules.map((rule) => (
              <div
                key={rule.id}
                className="py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CategoryIcon
                    name={rule.categoryIcon}
                    className="w-4 h-4 shrink-0"
                    color={rule.categoryColor}
                  />
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-[#F4F6F8] truncate">
                      {rule.displayVendor}
                    </p>
                    <p className="text-[13px] text-[#9BA5B4] tabular-nums">
                      {rule.categoryName} ({rule.type}) · {rule.hitCount}{" "}
                      {rule.hitCount === 1 ? "match" : "matches"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Remove rule for ${rule.displayVendor}`}
                  onClick={() => handleDeleteVendorRule(rule.id)}
                  className="btn-transition p-1.5 rounded-lg text-[#737F91] hover:text-[#F43F5E] hover:bg-[#161B22] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Data Portability */}
      <section className="surface-panel rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-[18px] font-bold text-[#F4F6F8]">
            Backup & CSV portability
          </h2>
          <p className="text-[14px] text-[#9BA5B4] mt-1">
            Export your entire transaction history or bulk import from a spreadsheet.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="btn-transition rounded-xl bg-[#161B22] hover:bg-[#1C222B] border border-white/10 px-4 py-2.5 text-[13px] font-medium text-[#F4F6F8] flex items-center gap-2 cursor-pointer"
          >
            <Upload className="w-4 h-4 text-[#9BA5B4]" />
            Import CSV
          </button>
          <a
            href="/api/transactions/export"
            className="btn-transition rounded-xl bg-[#161B22] hover:bg-[#1C222B] border border-white/10 px-4 py-2.5 text-[13px] font-medium text-[#F4F6F8] flex items-center gap-2"
          >
            <Download className="w-4 h-4 text-[#9BA5B4]" />
            Export full CSV
          </a>
        </div>
      </section>

      {/* Security & Password Recovery */}
      <section className="surface-panel rounded-2xl p-5 sm:p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-[18px] font-bold text-[#F4F6F8]">
              Security & password recovery
            </h2>
            <p className="text-[13px] text-[#9BA5B4] mt-0.5">
              Update your password, rotate your recovery code, or lock this device.
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="btn-transition self-start sm:self-auto rounded-xl bg-[#161B22] hover:bg-[#F43F5E]/15 border border-white/10 hover:border-[#F43F5E]/40 px-4 py-2 text-[13px] font-medium text-[#F4F6F8] hover:text-[#F43F5E] flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2 border-t border-white/[0.08]">
          {/* Change Password */}
          <form onSubmit={handleChangePassword} className="space-y-3">
            <h3 className="font-display text-[15px] font-bold text-[#F4F6F8]">
              Change password
            </h3>
            <input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-2.5 text-[14px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
            />
            <input
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 8 characters)"
              className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-2.5 text-[14px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
            />
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-2.5 text-[14px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
            />
            {pwMsg && (
              <p
                className={`text-[13px] ${
                  pwMsg.type === "ok" ? "text-[#10B981]" : "text-[#F43F5E]"
                }`}
              >
                {pwMsg.text}
              </p>
            )}
            <button
              type="submit"
              disabled={savingPw}
              className="btn-transition rounded-xl bg-[#161B22] hover:bg-[#1C222B] border border-white/10 px-4 py-2.5 text-[13px] font-semibold text-[#F4F6F8] cursor-pointer"
            >
              {savingPw ? "Updating..." : "Update password"}
            </button>
          </form>

          {/* Recovery Code */}
          <div className="space-y-3">
            <h3 className="font-display text-[15px] font-bold text-[#F4F6F8]">
              Recovery code
            </h3>
            <p className="text-[13px] text-[#9BA5B4]">
              Regenerating replaces your previous recovery code immediately. If you ever lose both your password and recovery code, set a temporary reset key via{" "}
              <code className="text-[#F4F6F8]">wrangler secret put EMERGENCY_RESET_KEY</code>{" "}
              and enter it on the Forgot Password screen.
            </p>

            {newRecoveryCode && (
              <div className="rounded-xl bg-[#161B22] border border-[#10B981]/40 p-3.5 flex items-center justify-between gap-2">
                <span className="font-display text-[14px] font-bold text-[#F4F6F8] tabular-nums select-all break-all">
                  {newRecoveryCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="shrink-0 rounded-lg bg-[#0F1217] border border-white/10 px-3 py-1.5 text-[13px] text-[#F4F6F8] flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#10B981]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[#9BA5B4]" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={regenLoading}
              onClick={handleRegenerateCode}
              className="btn-transition rounded-xl bg-[#161B22] hover:bg-[#1C222B] border border-white/10 px-4 py-2.5 text-[13px] font-semibold text-[#F4F6F8] flex items-center gap-2 cursor-pointer"
            >
              <KeyRound className="w-4 h-4 text-[#10B981]" />
              {regenLoading ? "Generating..." : "Regenerate recovery code"}
            </button>
          </div>
        </div>
      </section>

      <CsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          onCategoriesChanged();
          onDataMutated();
        }}
      />
    </div>
  );
}
