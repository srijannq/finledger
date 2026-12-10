import { useState, type FormEvent } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { api, ApiError } from "../lib/api.ts";
import type { FiscalYearMode } from "../../shared/types.ts";

interface AuthGateProps {
  initialized: boolean;
  onAuthenticated: (mode?: FiscalYearMode, activeCycleMonth?: string) => void;
}

export function AuthGate({ initialized, onAuthenticated }: AuthGateProps) {
  const [view, setView] = useState<"login" | "recover" | "setup" | "code">(
    initialized ? "login" : "setup",
  );
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryCodeInput, setRecoveryCodeInput] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [generatedCode, setGeneratedCode] = useState("");
  const [pendingMode, setPendingMode] = useState<FiscalYearMode>("calendar");
  const [pendingCycleMonth, setPendingCycleMonth] = useState<string | undefined>(undefined);
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSetup(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await api.auth.setup(password);
      setGeneratedCode(res.recoveryCode);
      setPendingMode("calendar");
      setSavedConfirmed(false);
      setView("code");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to initialize workspace.");
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!password) {
      setError("Enter your password.");
      return;
    }
    setLoading(true);
    try {
      const res = await api.auth.login(password);
      onAuthenticated(res.fiscalYearMode, res.activeCycleMonth);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign in failed.");
    } finally {
      setLoading(false);
    }
  }

  async function handleRecover(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!recoveryCodeInput.trim()) {
      setError("Enter your recovery code.");
      return;
    }
    if (password.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await api.auth.recover(recoveryCodeInput.trim(), password);
      setGeneratedCode(res.recoveryCode);
      setPendingMode(res.fiscalYearMode);
      setPendingCycleMonth(res.activeCycleMonth);
      setSavedConfirmed(false);
      setView("code");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Recovery failed.");
    } finally {
      setLoading(false);
    }
  }

  async function handleCopyCode() {
    try {
      await navigator.clipboard.writeText(generatedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="min-h-dvh bg-[#080A0D] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-3 mb-8">
          <img src="/icon.svg" alt="" className="w-9 h-9 rounded-lg" />
          <span className="font-display text-2xl font-bold tracking-tight text-[#F4F6F8]">
            FinLedger
          </span>
        </div>

        <div className="surface-panel rounded-2xl p-6 sm:p-8">
          {view === "setup" && (
            <>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F6F8]">
                Set up your ledger
              </h1>
              <p className="mt-2 text-[15px] text-[#9BA5B4]">
                Create a password to lock your personal finance dashboard. You will receive a one-time recovery code next.
              </p>

              <form onSubmit={handleSetup} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="setup-pw" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                    Password (minimum 8 characters)
                  </label>
                  <div className="relative">
                    <input
                      id="setup-pw"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Choose a strong password"
                      className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-3 pr-11 text-[15px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#737F91] hover:text-[#F4F6F8] p-1"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="setup-pw-confirm" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                    Confirm password
                  </label>
                  <input
                    id="setup-pw-confirm"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-3 text-[15px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
                  />
                </div>

                {error && (
                  <p className="text-[13px] text-[#F43F5E]" role="alert">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="btn-transition w-full rounded-xl bg-[#10B981] hover:bg-[#0EA572] disabled:opacity-60 text-[#04140E] font-semibold text-[15px] py-3 px-4 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  {loading ? "Creating vault..." : "Create ledger"}
                </button>
              </form>
            </>
          )}

          {view === "login" && (
            <>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F6F8]">
                Unlock your ledger
              </h1>
              <p className="mt-2 text-[15px] text-[#9BA5B4]">
                Sign in once to keep this device connected for 30 days.
              </p>

              <form onSubmit={handleLogin} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="login-pw" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="login-pw"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-3 pr-11 text-[15px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#737F91] hover:text-[#F4F6F8] p-1"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {error && (
                  <p className="text-[13px] text-[#F43F5E]" role="alert">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="btn-transition w-full rounded-xl bg-[#10B981] hover:bg-[#0EA572] disabled:opacity-60 text-[#04140E] font-semibold text-[15px] py-3 px-4 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  {loading ? "Unlocking..." : "Sign in"}
                </button>
              </form>

              <div className="mt-5 pt-4 border-t border-white/[0.08] flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setPassword("");
                    setConfirmPassword("");
                    setView("recover");
                  }}
                  className="btn-transition text-[13px] text-[#9BA5B4] hover:text-[#F4F6F8] cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
            </>
          )}

          {view === "recover" && (
            <>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F6F8]">
                Reset password
              </h1>
              <p className="mt-2 text-[15px] text-[#9BA5B4]">
                Enter your saved recovery code and choose a new password. Your recovery code will rotate automatically after reset.
              </p>

              <form onSubmit={handleRecover} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="recover-code" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                    Recovery code
                  </label>
                  <input
                    id="recover-code"
                    type="text"
                    value={recoveryCodeInput}
                    onChange={(e) => setRecoveryCodeInput(e.target.value)}
                    placeholder="FIN-XXXX-XXXX-XXXX-XXXX"
                    className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-3 text-[15px] text-[#F4F6F8] placeholder-[#737F91] tabular-nums uppercase focus:outline-none focus:border-[#10B981]"
                  />
                </div>

                <div>
                  <label htmlFor="recover-pw" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                    New password (minimum 8 characters)
                  </label>
                  <input
                    id="recover-pw"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Choose a new password"
                    className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-3 text-[15px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
                  />
                </div>

                <div>
                  <label htmlFor="recover-pw-confirm" className="block text-[13px] font-medium text-[#9BA5B4] mb-1.5">
                    Confirm new password
                  </label>
                  <input
                    id="recover-pw-confirm"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    className="w-full rounded-xl bg-[#161B22] border border-white/10 px-4 py-3 text-[15px] text-[#F4F6F8] placeholder-[#737F91] focus:outline-none focus:border-[#10B981]"
                  />
                </div>

                {error && (
                  <p className="text-[13px] text-[#F43F5E]" role="alert">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="btn-transition w-full rounded-xl bg-[#10B981] hover:bg-[#0EA572] disabled:opacity-60 text-[#04140E] font-semibold text-[15px] py-3 px-4 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  {loading ? "Resetting..." : "Reset password and sign in"}
                </button>
              </form>

              <div className="mt-5 pt-4 border-t border-white/[0.08] flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setView("login");
                  }}
                  className="btn-transition text-[13px] text-[#9BA5B4] hover:text-[#F4F6F8] cursor-pointer"
                >
                  Back to sign in
                </button>
              </div>
            </>
          )}

          {view === "code" && (
            <>
              <div className="flex items-center gap-2.5 text-[#10B981] mb-2">
                <ShieldCheck className="w-5 h-5" />
                <span className="text-[13px] font-medium">One-time recovery code</span>
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F6F8]">
                Save your recovery code
              </h1>
              <p className="mt-2 text-[15px] text-[#9BA5B4]">
                Store this code in a password manager or notes app. It is shown only once and lets you reset your password if you forget it.
              </p>

              <div className="mt-5 rounded-xl bg-[#161B22] border border-white/10 p-4 flex items-center justify-between gap-3">
                <span className="font-display text-[15px] sm:text-[16px] font-bold tracking-wide text-[#F4F6F8] tabular-nums select-all break-all">
                  {generatedCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="btn-transition shrink-0 rounded-lg bg-[#0F1217] border border-white/10 hover:border-white/25 px-3 py-2 text-[13px] font-medium text-[#F4F6F8] flex items-center gap-1.5 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4 text-[#10B981]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-[#9BA5B4]" />
                      Copy
                    </>
                  )}
                </button>
              </div>

              <label className="mt-5 flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={savedConfirmed}
                  onChange={(e) => setSavedConfirmed(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-white/20 bg-[#161B22] accent-[#10B981]"
                />
                <span className="text-[13px] text-[#9BA5B4]">
                  I have saved my recovery code in a safe place.
                </span>
              </label>

              <button
                type="button"
                disabled={!savedConfirmed}
                onClick={() => onAuthenticated(pendingMode, pendingCycleMonth)}
                className="btn-transition mt-6 w-full rounded-xl bg-[#10B981] hover:bg-[#0EA572] disabled:opacity-40 disabled:cursor-not-allowed text-[#04140E] font-semibold text-[15px] py-3 px-4 cursor-pointer"
              >
                Continue to dashboard
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
