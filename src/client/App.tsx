import { useCallback, useEffect, useMemo, useState } from "react";
import {
  getActiveCycleMonth,
  getFiscalQuarterForMonth,
  getFiscalYearForDate,
  parseYearMonth,
  stepPeriod,
  todayISO,
} from "../shared/periods.ts";
import type {
  AnalyticsResponse,
  AuthStatus,
  Category,
  CycleAnchor,
  FiscalYearMode,
  PeriodType,
  Transaction,
} from "../shared/types.ts";
import { AppShell, type NavTab } from "./components/AppShell.tsx";
import { AuthGate } from "./components/AuthGate.tsx";
import { EntrySheet } from "./components/EntrySheet.tsx";
import { ScanSheet } from "./components/ScanSheet.tsx";
import { api, isAbortError, setOnUnauthorized } from "./lib/api.ts";
import { BudgetsPage } from "./pages/BudgetsPage.tsx";
import { OverviewPage } from "./pages/OverviewPage.tsx";
import { RecurringPage } from "./pages/RecurringPage.tsx";
import { SettingsPage } from "./pages/SettingsPage.tsx";
import { TransactionsPage } from "./pages/TransactionsPage.tsx";

export function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>("overview");
  const [mode, setMode] = useState<FiscalYearMode>("calendar");

  const now = new Date();
  const [period, setPeriod] = useState<PeriodType>("monthly");
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [quarter, setQuarter] = useState(getFiscalQuarterForMonth(now.getMonth() + 1, "calendar"));

  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [tabLoading, setTabLoading] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [cycleAnchors, setCycleAnchors] = useState<CycleAnchor[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);

  const [entrySheetOpen, setEntrySheetOpen] = useState(false);
  const [scanSheetOpen, setScanSheetOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const activeCycleMonth = useMemo(() => {
    if (cycleAnchors.length > 0) {
      return getActiveCycleMonth(cycleAnchors, todayISO()).accountingMonth;
    }
    return analytics?.activeCycleMonth ?? authStatus?.activeCycleMonth ?? todayISO().slice(0, 7);
  }, [cycleAnchors, analytics?.activeCycleMonth, authStatus?.activeCycleMonth]);

  const applyCycleAnchorToPeriod = useCallback(
    (targetYm: string, targetPeriod: PeriodType, targetMode: FiscalYearMode) => {
      const { year: cyYear, month: cyMonth } = parseYearMonth(targetYm);
      if (targetPeriod === "monthly") {
        setYear(cyYear);
        setMonth(cyMonth);
      } else {
        setYear(getFiscalYearForDate(cyYear, cyMonth, targetMode));
        setQuarter(getFiscalQuarterForMonth(cyMonth, targetMode));
      }
    },
    [],
  );

  const checkAuth = useCallback(async () => {
    try {
      const status = await api.auth.status();
      setAuthStatus(status);
      const nextMode = status.fiscalYearMode ?? "calendar";
      if (status.fiscalYearMode) {
        setMode(status.fiscalYearMode);
      }
      if (status.authenticated && status.activeCycleMonth) {
        const { year: cyYear, month: cyMonth } = parseYearMonth(status.activeCycleMonth);
        setYear(cyYear);
        setMonth(cyMonth);
        setQuarter(getFiscalQuarterForMonth(cyMonth, nextMode));
      }
    } catch {
      setAuthStatus({ initialized: true, authenticated: false });
    }
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      setAuthStatus((prev) =>
        prev ? { ...prev, authenticated: false } : { initialized: true, authenticated: false },
      );
    });
    checkAuth();
  }, [checkAuth]);

  const loadCategories = useCallback(async () => {
    if (!authStatus?.authenticated) return;
    const res = await api.categories.list();
    setCategories(res.categories);
  }, [authStatus?.authenticated]);

  const loadCycleAnchors = useCallback(async () => {
    if (!authStatus?.authenticated) return;
    const res = await api.transactions.cycleAnchors();
    setCycleAnchors(res.anchors);
  }, [authStatus?.authenticated]);

  useEffect(() => {
    if (!authStatus?.authenticated) {
      setAnalyticsLoading(false);
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setAnalyticsLoading(true);

    api
      .analytics({ period, year, month, quarter, mode }, controller.signal)
      .then((res) => {
        if (!cancelled) {
          setAnalytics(res);
          setAnalyticsLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled && !isAbortError(err)) {
          console.error("Failed to load analytics:", err);
          setAnalyticsLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [authStatus?.authenticated, period, year, month, quarter, mode, refreshKey]);

  const isLoadingBarActive =
    (activeTab === "overview" && analyticsLoading) ||
    (activeTab !== "overview" && tabLoading);

  function handleSelectTab(nextTab: NavTab) {
    if (nextTab === activeTab) return;
    if (nextTab === "overview") {
      setTabLoading(false);
    }
    setActiveTab(nextTab);
  }

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    loadCycleAnchors();
  }, [loadCycleAnchors, refreshKey]);

  function handleChangePeriod(nextPeriod: PeriodType) {
    setPeriod(nextPeriod);
    applyCycleAnchorToPeriod(activeCycleMonth, nextPeriod, mode);
  }

  function handleStepPeriod(delta: number) {
    const next = stepPeriod({ period, year, month, quarter, mode }, delta);
    setYear(next.year);
    setMonth(next.month);
    setQuarter(next.quarter);
  }

  function handleResetCurrent() {
    applyCycleAnchorToPeriod(activeCycleMonth, period, mode);
  }

  function handleDrillToMonth(targetYear: number, targetMonth: number) {
    setPeriod("monthly");
    setYear(targetYear);
    setMonth(targetMonth);
  }

  async function handleChangeFiscalMode(nextMode: FiscalYearMode) {
    await api.settings.update({ fiscalYearMode: nextMode });
    setMode(nextMode);
    if (period !== "monthly") {
      applyCycleAnchorToPeriod(activeCycleMonth, period, nextMode);
    }
    setRefreshKey((k) => k + 1);
  }

  function triggerRefresh(savedTx?: Transaction) {
    if (savedTx?.startsCycle) {
      applyCycleAnchorToPeriod(savedTx.accountingMonth, period, mode);
    }
    setRefreshKey((k) => k + 1);
  }

  if (!authStatus) {
    return (
      <div className="min-h-dvh bg-[#080A0D] flex items-center justify-center">
        <span className="font-display text-xl font-bold text-[#9BA5B4]">FinLedger</span>
      </div>
    );
  }

  if (!authStatus.authenticated) {
    return (
      <AuthGate
        initialized={authStatus.initialized}
        onAuthenticated={(authenticatedMode, cycleMonth) => {
          const nextMode = authenticatedMode ?? mode;
          if (authenticatedMode) setMode(authenticatedMode);
          if (cycleMonth) {
            applyCycleAnchorToPeriod(cycleMonth, period, nextMode);
          }
          setAuthStatus({
            initialized: true,
            authenticated: true,
            fiscalYearMode: nextMode,
            activeCycleMonth: cycleMonth,
          });
          setRefreshKey((k) => k + 1);
        }}
      />
    );
  }

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={handleSelectTab}
      onAddEntry={() => {
        setEditingTx(null);
        setEntrySheetOpen(true);
      }}
      dueRecurringCount={analytics?.dueRecurringCount ?? 0}
      loading={isLoadingBarActive}
    >
      <div key={activeTab} className="page-enter">
        {activeTab === "overview" && (
          <OverviewPage
            data={analytics}
            loading={analyticsLoading}
            period={period}
            year={year}
            month={month}
            quarter={quarter}
            mode={mode}
            onChangePeriod={handleChangePeriod}
            onStepPeriod={handleStepPeriod}
            onResetCurrent={handleResetCurrent}
            onDrillToMonth={handleDrillToMonth}
            onEditTransaction={(tx) => {
              setEditingTx(tx);
              setEntrySheetOpen(true);
            }}
            onAddEntry={() => {
              setEditingTx(null);
              setEntrySheetOpen(true);
            }}
            onGoTransactions={() => handleSelectTab("transactions")}
            onGoBudgets={() => handleSelectTab("budgets")}
            onGoRecurring={() => handleSelectTab("recurring")}
          />
        )}

        {activeTab === "transactions" && (
          <TransactionsPage
            categories={categories}
            refreshKey={refreshKey}
            onLoadingChange={setTabLoading}
            onEditTransaction={(tx) => {
              setEditingTx(tx);
              setEntrySheetOpen(true);
            }}
            onAddEntry={() => {
              setEditingTx(null);
              setEntrySheetOpen(true);
            }}
            onOpenScan={() => setScanSheetOpen(true)}
            onDataMutated={() => triggerRefresh()}
          />
        )}

        {activeTab === "budgets" && (
          <BudgetsPage
            categories={categories}
            activeCycleMonth={activeCycleMonth}
            refreshKey={refreshKey}
            onLoadingChange={setTabLoading}
            onDataMutated={() => triggerRefresh()}
          />
        )}

        {activeTab === "recurring" && (
          <RecurringPage
            categories={categories}
            refreshKey={refreshKey}
            onLoadingChange={setTabLoading}
            onDataMutated={() => triggerRefresh()}
          />
        )}

        {activeTab === "settings" && (
          <SettingsPage
            fiscalYearMode={mode}
            categories={categories}
            onLoadingChange={setTabLoading}
            onChangeFiscalYearMode={handleChangeFiscalMode}
            onCategoriesChanged={loadCategories}
            onDataMutated={() => triggerRefresh()}
            onLoggedOut={() => {
              setAnalytics(null);
              setCategories([]);
              setCycleAnchors([]);
              setAuthStatus({ initialized: true, authenticated: false });
            }}
          />
        )}
      </div>

      <EntrySheet
        open={entrySheetOpen}
        editing={editingTx}
        categories={categories}
        cycleAnchors={cycleAnchors}
        onClose={() => {
          setEntrySheetOpen(false);
          setEditingTx(null);
        }}
        onSaved={(savedTx) => triggerRefresh(savedTx)}
        onOpenScan={() => setScanSheetOpen(true)}
      />

      <ScanSheet
        open={scanSheetOpen}
        categories={categories}
        cycleAnchors={cycleAnchors}
        onClose={() => setScanSheetOpen(false)}
        onSaved={(savedTxs) => {
          const cycleTx = savedTxs.find((t) => t.startsCycle);
          triggerRefresh(cycleTx);
        }}
        onCategoriesChanged={loadCategories}
      />
    </AppShell>
  );
}

export default App;
