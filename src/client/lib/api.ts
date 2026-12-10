import { parseINRToPaise } from "../../shared/format.ts";
import type {
  AnalyticsResponse,
  AppSettings,
  AuthStatus,
  BudgetsResponse,
  Category,
  CycleAnchor,
  EntryType,
  FiscalYearMode,
  MerchantRule,
  PaymentMethod,
  PeriodType,
  RecurringFrequency,
  RecurringRule,
  ScanScreenshotResponse,
  Transaction,
} from "../../shared/types.ts";

export class ApiError extends Error {
  status: number;
  data?: Record<string, unknown>;

  constructor(message: string, status: number, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (typeof err === "object" &&
      err !== null &&
      (err as { name?: string }).name === "AbortError")
  );
}

let onUnauthorizedCallback: (() => void) | null = null;

export function setOnUnauthorized(cb: () => void) {
  onUnauthorizedCallback = cb;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: "same-origin",
  });

  if (res.status === 401 && !path.startsWith("/api/auth/")) {
    onUnauthorizedCallback?.();
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = {};
    }
  }

  if (!res.ok) {
    const msg =
      typeof json.error === "string"
        ? json.error
        : `Request failed with status ${res.status}`;
    throw new ApiError(msg, res.status, json);
  }

  return json as T;
}

export const api = {
  auth: {
    status: () => request<AuthStatus>("/api/auth/status"),
    setup: (password: string) =>
      request<{ initialized: boolean; authenticated: boolean; recoveryCode: string }>(
        "/api/auth/setup",
        { method: "POST", body: JSON.stringify({ password }) },
      ),
    login: (password: string) =>
      request<{
        authenticated: boolean;
        fiscalYearMode: FiscalYearMode;
        activeCycleMonth?: string;
      }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ password }),
      }),
    logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
    recover: (recoveryCode: string, newPassword: string) =>
      request<{
        authenticated: boolean;
        recoveryCode: string;
        fiscalYearMode: FiscalYearMode;
        activeCycleMonth?: string;
      }>("/api/auth/recover", {
        method: "POST",
        body: JSON.stringify({ recoveryCode, newPassword }),
      }),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<{ ok: boolean }>("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      }),
    regenerateRecovery: () =>
      request<{ recoveryCode: string }>("/api/auth/regenerate-recovery", {
        method: "POST",
      }),
  },

  analytics: (
    params: {
      period: PeriodType;
      year: number;
      month: number;
      quarter: number;
      mode: FiscalYearMode;
    },
    signal?: AbortSignal,
  ) => {
    const qs = new URLSearchParams({
      period: params.period,
      year: String(params.year),
      month: String(params.month),
      quarter: String(params.quarter),
      mode: params.mode,
    });
    return request<AnalyticsResponse>(`/api/analytics?${qs.toString()}`, { signal });
  },

  transactions: {
    cycleAnchors: () =>
      request<{ anchors: CycleAnchor[] }>("/api/transactions/cycle-anchors"),
    list: (
      params: {
        startDate?: string;
        endDate?: string;
        accountingMonth?: string;
        type?: EntryType | "";
        categoryId?: string;
        paymentMethod?: PaymentMethod | "";
        search?: string;
        limit?: number;
        offset?: number;
      },
      signal?: AbortSignal,
    ) => {
      const qs = new URLSearchParams();
      if (params.startDate) qs.set("startDate", params.startDate);
      if (params.endDate) qs.set("endDate", params.endDate);
      if (params.accountingMonth) qs.set("accountingMonth", params.accountingMonth);
      if (params.type) qs.set("type", params.type);
      if (params.categoryId) qs.set("categoryId", params.categoryId);
      if (params.paymentMethod) qs.set("paymentMethod", params.paymentMethod);
      if (params.search) qs.set("search", params.search);
      if (params.limit) qs.set("limit", String(params.limit));
      if (params.offset) qs.set("offset", String(params.offset));
      return request<{ transactions: Transaction[]; totalCount: number }>(
        `/api/transactions?${qs.toString()}`,
        { signal },
      );
    },
    create: (payload: {
      type: EntryType;
      amountPaise: number;
      categoryId: string;
      date: string;
      accountingMonth?: string;
      startsCycle?: boolean;
      note: string;
      paymentMethod: PaymentMethod | null;
    }) =>
      request<{ transaction: Transaction }>("/api/transactions", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    update: (
      id: string,
      payload: {
        type: EntryType;
        amountPaise: number;
        categoryId: string;
        date: string;
        accountingMonth?: string;
        startsCycle?: boolean;
        note: string;
        paymentMethod: PaymentMethod | null;
      },
    ) =>
      request<{ transaction: Transaction }>(`/api/transactions/${id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    delete: (id: string) =>
      request<{ ok: boolean }>(`/api/transactions/${id}`, { method: "DELETE" }),
    importRows: (
      rows: Array<{
        date: string;
        accountingMonth?: string;
        type: EntryType;
        category: string;
        amountPaise: number;
        paymentMethod: PaymentMethod | null;
        note: string;
      }>,
    ) =>
      request<{ importedCount: number; createdCategories: number }>(
        "/api/transactions/import",
        { method: "POST", body: JSON.stringify({ rows }) },
      ),
  },

  categories: {
    list: () => request<{ categories: Category[] }>("/api/categories"),
    create: (payload: {
      name: string;
      type: EntryType;
      color: string;
      icon: string;
    }) =>
      request<{ category: Category }>("/api/categories", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    update: (
      id: string,
      payload: { name: string; color: string; icon: string },
    ) =>
      request<{ category: Category }>(`/api/categories/${id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    delete: (id: string, reassignTo?: string) => {
      const qs = reassignTo ? `?reassignTo=${encodeURIComponent(reassignTo)}` : "";
      return request<{ ok: boolean }>(`/api/categories/${id}${qs}`, {
        method: "DELETE",
      });
    },
  },

  budgets: {
    get: (year: number, month: number, signal?: AbortSignal) =>
      request<BudgetsResponse>(`/api/budgets?year=${year}&month=${month}`, { signal }),
    upsert: (categoryId: string, monthlyLimitPaise: number) =>
      request<{ id: string }>("/api/budgets", {
        method: "PUT",
        body: JSON.stringify({ categoryId, monthlyLimitPaise }),
      }),
    delete: (id: string) =>
      request<{ ok: boolean }>(`/api/budgets/${id}`, { method: "DELETE" }),
  },

  recurring: {
    list: (signal?: AbortSignal) =>
      request<{ rules: RecurringRule[] }>("/api/recurring", { signal }),
    create: (payload: {
      title: string;
      type: EntryType;
      amountPaise: number;
      categoryId: string;
      paymentMethod: PaymentMethod | null;
      note: string;
      frequency: RecurringFrequency;
      dayOfMonth: number;
      nextDueDate: string;
      active: boolean;
      countsNextMonth?: boolean;
    }) =>
      request<{ id: string }>("/api/recurring", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    update: (
      id: string,
      payload: {
        title: string;
        type: EntryType;
        amountPaise: number;
        categoryId: string;
        paymentMethod: PaymentMethod | null;
        note: string;
        frequency: RecurringFrequency;
        dayOfMonth: number;
        nextDueDate: string;
        active: boolean;
        countsNextMonth?: boolean;
      },
    ) =>
      request<{ ok: boolean }>(`/api/recurring/${id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    delete: (id: string) =>
      request<{ ok: boolean }>(`/api/recurring/${id}`, { method: "DELETE" }),
    log: (
      id: string,
      payload?: { amountPaise?: number; date?: string; note?: string },
    ) =>
      request<{ transactionId: string; nextDueDate: string }>(
        `/api/recurring/${id}/log`,
        { method: "POST", body: JSON.stringify(payload ?? {}) },
      ),
    skip: (id: string) =>
      request<{ nextDueDate: string }>(`/api/recurring/${id}/skip`, {
        method: "POST",
      }),
  },

  settings: {
    get: () => request<AppSettings>("/api/settings"),
    update: (payload: Partial<AppSettings>) =>
      request<AppSettings>("/api/settings", {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
  },

  scan: {
    extract: (imageDataUrl: string) =>
      request<ScanScreenshotResponse>("/api/scan", {
        method: "POST",
        body: JSON.stringify({ imageDataUrl }),
      }),
    confirm: (
      items: Array<{
        type: EntryType;
        amountPaise: number;
        categoryId: string;
        date: string;
        accountingMonth?: string;
        startsCycle?: boolean;
        note: string;
        paymentMethod: PaymentMethod | null;
        rememberMerchant?: boolean;
        vendor?: string;
        upiId?: string | null;
      }>,
    ) =>
      request<{
        savedCount: number;
        rulesSavedCount: number;
        transactions: Transaction[];
      }>("/api/scan/confirm", {
        method: "POST",
        body: JSON.stringify({ items }),
      }),
    rules: (signal?: AbortSignal) =>
      request<{ rules: MerchantRule[] }>("/api/scan/rules", { signal }),
    deleteRule: (id: string) =>
      request<{ ok: boolean }>(`/api/scan/rules/${id}`, { method: "DELETE" }),
  },
};

export interface ParsedCsvRow {
  lineNumber: number;
  date: string;
  accountingMonth?: string;
  type: EntryType;
  category: string;
  amountPaise: number;
  paymentMethod: PaymentMethod | null;
  note: string;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function normalizeCsvDate(raw: string): string | null {
  const cleaned = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return cleaned;
  // Support DD/MM/YYYY or DD-MM-YYYY
  const dmy = cleaned.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return null;
}

export function parseCsvTransactions(text: string): {
  rows: ParsedCsvRow[];
  errors: string[];
} {
  const lines = text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return { rows: [], errors: ["The CSV file is empty."] };
  }

  const headerCells = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = headerCells.findIndex((h) => h === "date");
  const accountingMonthIdx = headerCells.findIndex((h) => h === "accounting_month");
  const typeIdx = headerCells.findIndex((h) => h === "type");
  const categoryIdx = headerCells.findIndex((h) => h === "category");
  const amountIdx = headerCells.findIndex(
    (h) => h === "amount_inr" || h === "amount" || h === "amount_rs",
  );
  const methodIdx = headerCells.findIndex(
    (h) => h === "payment_method" || h === "payment" || h === "method",
  );
  const noteIdx = headerCells.findIndex((h) => h === "note" || h === "description");

  if (dateIdx === -1 || typeIdx === -1 || categoryIdx === -1 || amountIdx === -1) {
    return {
      rows: [],
      errors: [
        "CSV header must include columns: date, type, category, amount_inr (or amount).",
      ],
    };
  }

  const validMethods = new Set<string>(["UPI", "Card", "Bank", "Cash"]);
  const rows: ParsedCsvRow[] = [];
  const errors: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);
    const lineNum = i + 1;

    const isoDate = normalizeCsvDate(cells[dateIdx] ?? "");
    if (!isoDate) {
      errors.push(`Line ${lineNum}: invalid date "${cells[dateIdx] ?? ""}"`);
      continue;
    }

    const rawType = (cells[typeIdx] ?? "").trim().toLowerCase();
    if (rawType !== "income" && rawType !== "expense") {
      errors.push(`Line ${lineNum}: type must be "income" or "expense"`);
      continue;
    }

    const category = (cells[categoryIdx] ?? "").trim();
    if (!category) {
      errors.push(`Line ${lineNum}: category is required`);
      continue;
    }

    const amountPaise = parseINRToPaise(cells[amountIdx] ?? "");
    if (!amountPaise) {
      errors.push(`Line ${lineNum}: invalid amount "${cells[amountIdx] ?? ""}"`);
      continue;
    }

    const rawMethod = methodIdx >= 0 ? (cells[methodIdx] ?? "").trim() : "";
    const normalizedMethod =
      rawMethod.toUpperCase() === "UPI"
        ? "UPI"
        : rawMethod
          ? rawMethod[0].toUpperCase() + rawMethod.slice(1).toLowerCase()
          : "";
    const paymentMethod = validMethods.has(normalizedMethod)
      ? (normalizedMethod as PaymentMethod)
      : null;

    const note = noteIdx >= 0 ? (cells[noteIdx] ?? "").trim() : "";
    const rawAccMonth =
      accountingMonthIdx >= 0 ? (cells[accountingMonthIdx] ?? "").trim() : "";
    const accountingMonth = /^\d{4}-\d{2}$/.test(rawAccMonth)
      ? rawAccMonth
      : undefined;

    rows.push({
      lineNumber: lineNum,
      date: isoDate,
      accountingMonth,
      type: rawType,
      category,
      amountPaise,
      paymentMethod,
      note,
    });
  }

  return { rows, errors };
}
