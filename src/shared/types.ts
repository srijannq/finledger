export type EntryType = "income" | "expense";

export type PaymentMethod = "UPI" | "Card" | "Bank" | "Cash";

export type PeriodType = "monthly" | "quarterly" | "yearly";

export type FiscalYearMode = "calendar" | "india_fy";

export type RecurringFrequency = "monthly" | "quarterly" | "yearly";

export interface Category {
  id: string;
  name: string;
  type: EntryType;
  color: string;
  icon: string;
  sortOrder: number;
  transactionCount?: number;
}

export interface Transaction {
  id: string;
  type: EntryType;
  amountPaise: number;
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  categoryIcon: string;
  date: string; // YYYY-MM-DD
  accountingMonth: string; // YYYY-MM
  startsCycle: boolean;
  note: string;
  paymentMethod: PaymentMethod | null;
  recurringId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CycleAnchor {
  id: string;
  date: string; // YYYY-MM-DD
  accountingMonth: string; // YYYY-MM
  createdAt: string;
}

export interface RecurringRule {
  id: string;
  title: string;
  type: EntryType;
  amountPaise: number;
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  categoryIcon: string;
  paymentMethod: PaymentMethod | null;
  note: string;
  frequency: RecurringFrequency;
  dayOfMonth: number;
  nextDueDate: string; // YYYY-MM-DD
  lastLoggedDate: string | null;
  active: boolean;
  countsNextMonth: boolean;
  isDue: boolean;
}

export interface BudgetItem {
  id: string;
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  categoryIcon: string;
  monthlyLimitPaise: number;
  spentPaise: number;
  percentUsed: number;
}

export interface BudgetsResponse {
  year: number;
  month: number;
  monthLabel: string;
  overallLimitPaise: number;
  overallSpentPaise: number;
  overallPercentUsed: number;
  items: BudgetItem[];
}

export interface AnalyticsBucket {
  key: string;
  label: string;
  shortLabel: string;
  startDate: string;
  endDate: string;
  incomePaise: number;
  expensePaise: number;
  netPaise: number;
  drillYear?: number;
  drillMonth?: number;
}

export interface CategoryBreakdownItem {
  categoryId: string;
  name: string;
  color: string;
  icon: string;
  totalPaise: number;
  percentage: number;
  transactionCount: number;
}

export interface PaymentMethodBreakdownItem {
  method: PaymentMethod | "Unspecified";
  totalPaise: number;
  percentage: number;
  transactionCount: number;
}

export interface AnalyticsResponse {
  period: PeriodType;
  mode: FiscalYearMode;
  label: string;
  previousLabel: string;
  startDate: string;
  endDate: string;
  previousStartDate: string;
  previousEndDate: string;
  totals: {
    incomePaise: number;
    expensePaise: number;
    netPaise: number;
    savingsRate: number;
    incomeDeltaPct: number | null;
    expenseDeltaPct: number | null;
    netDeltaPct: number | null;
    savingsRateDeltaPts: number | null;
  };
  previousTotals: {
    incomePaise: number;
    expensePaise: number;
    netPaise: number;
    savingsRate: number;
  };
  buckets: AnalyticsBucket[];
  expenseCategories: CategoryBreakdownItem[];
  incomeCategories: CategoryBreakdownItem[];
  paymentMethods: PaymentMethodBreakdownItem[];
  recentTransactions: Transaction[];
  dueRecurringCount: number;
  activeCycleMonth: string;
  cycleNote?: string | null;
  monthlyBudgetSummary: {
    monthLabel: string;
    overallLimitPaise: number;
    overallSpentPaise: number;
    percentUsed: number;
    overLimitCount: number;
    warningCount: number;
  };
}

export interface AppSettings {
  fiscalYearMode: FiscalYearMode;
  overallMonthlyBudgetPaise: number;
}

export interface AuthStatus {
  initialized: boolean;
  authenticated: boolean;
  fiscalYearMode?: FiscalYearMode;
  activeCycleMonth?: string;
}

export type CategoryConfidence = "high" | "medium" | "low" | "none";
export type CategorySource = "learned" | "rule" | "decision" | "ai" | "unmatched";

export interface MerchantRule {
  id: string;
  matchKey: string;
  displayVendor: string;
  type: EntryType;
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  categoryIcon: string;
  hitCount: number;
  updatedAt: string;
}

export interface ExtractedTransactionDraft {
  tempId: string;
  type: EntryType;
  amountPaise: number;
  date: string; // YYYY-MM-DD
  accountingMonth: string; // YYYY-MM
  startsCycle: boolean;
  vendor: string;
  upiId: string | null;
  referenceId: string | null;
  note: string;
  paymentMethod: PaymentMethod | null;
  categoryId: string | null;
  categoryConfidence: CategoryConfidence;
  categoryProbability: number | null;
  categorySource: CategorySource;
  categoryReason: string;
  possibleDuplicate: boolean;
  rememberByDefault: boolean;
}

export interface ScanScreenshotResponse {
  documentType: "upi_receipt" | "bank_statement" | "invoice" | "unknown";
  extractor: "gemini" | "workers_ai";
  classifier: "rules" | "gemini_decision" | "workers_ai";
  items: ExtractedTransactionDraft[];
  warnings: string[];
}
