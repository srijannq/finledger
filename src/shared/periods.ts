import type {
  EntryType,
  FiscalYearMode,
  PeriodType,
  RecurringFrequency,
} from "./types.ts";

const MONTH_NAMES_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const MONTH_NAMES_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatISODate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function todayISO(): string {
  const now = new Date();
  return formatISODate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function yesterdayISO(): string {
  const now = new Date();
  now.setDate(now.getDate() - 1);
  return formatISODate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function getMonthLabel(year: number, month: number, short = false): string {
  const names = short ? MONTH_NAMES_SHORT : MONTH_NAMES_FULL;
  return `${names[month - 1] ?? ""} ${year}`;
}

/**
 * For Indian FY, `year` denotes the starting calendar year of the FY.
 * E.g. FY 2026-27 has fyStartYear = 2026 (April 2026 through March 2027).
 */
export function getFiscalYearForDate(
  calendarYear: number,
  calendarMonth: number,
  mode: FiscalYearMode,
): number {
  if (mode === "calendar") return calendarYear;
  return calendarMonth >= 4 ? calendarYear : calendarYear - 1;
}

export function getFiscalQuarterForMonth(
  calendarMonth: number,
  mode: FiscalYearMode,
): number {
  if (mode === "calendar") {
    return Math.floor((calendarMonth - 1) / 3) + 1;
  }
  // Apr-Jun -> 1, Jul-Sep -> 2, Oct-Dec -> 3, Jan-Mar -> 4
  if (calendarMonth >= 4 && calendarMonth <= 6) return 1;
  if (calendarMonth >= 7 && calendarMonth <= 9) return 2;
  if (calendarMonth >= 10 && calendarMonth <= 12) return 3;
  return 4;
}

export interface PeriodBucketSpec {
  key: string;
  label: string;
  shortLabel: string;
  startDate: string;
  endDate: string;
  drillYear?: number;
  drillMonth?: number;
}

export interface PeriodSpec {
  period: PeriodType;
  mode: FiscalYearMode;
  year: number; // calendar year for monthly/calendar mode, or FY start year when mode='india_fy' and period!='monthly'
  month: number; // 1..12 (for monthly)
  quarter: number; // 1..4 (for quarterly)
  label: string;
  startDate: string;
  endDate: string;
  buckets: PeriodBucketSpec[];
}

export function getQuarterMonths(
  fiscalYear: number,
  quarter: number,
  mode: FiscalYearMode,
): Array<{ year: number; month: number }> {
  if (mode === "calendar") {
    const startMonth = (quarter - 1) * 3 + 1;
    return [0, 1, 2].map((offset) => ({
      year: fiscalYear,
      month: startMonth + offset,
    }));
  }
  // Indian FY: Q1 Apr-Jun (year), Q2 Jul-Sep (year), Q3 Oct-Dec (year), Q4 Jan-Mar (year+1)
  if (quarter === 1) return [4, 5, 6].map((m) => ({ year: fiscalYear, month: m }));
  if (quarter === 2) return [7, 8, 9].map((m) => ({ year: fiscalYear, month: m }));
  if (quarter === 3) return [10, 11, 12].map((m) => ({ year: fiscalYear, month: m }));
  return [1, 2, 3].map((m) => ({ year: fiscalYear + 1, month: m }));
}

export function getYearMonths(
  fiscalYear: number,
  mode: FiscalYearMode,
): Array<{ year: number; month: number }> {
  if (mode === "calendar") {
    return Array.from({ length: 12 }, (_, idx) => ({
      year: fiscalYear,
      month: idx + 1,
    }));
  }
  const months: Array<{ year: number; month: number }> = [];
  for (let m = 4; m <= 12; m++) {
    months.push({ year: fiscalYear, month: m });
  }
  for (let m = 1; m <= 3; m++) {
    months.push({ year: fiscalYear + 1, month: m });
  }
  return months;
}

export function formatFiscalYearLabel(fiscalYear: number, mode: FiscalYearMode): string {
  if (mode === "calendar") return String(fiscalYear);
  const nextShort = String((fiscalYear + 1) % 100).padStart(2, "0");
  return `FY ${fiscalYear}-${nextShort}`;
}

export function resolvePeriod(params: {
  period: PeriodType;
  year: number;
  month: number;
  quarter: number;
  mode: FiscalYearMode;
}): PeriodSpec {
  const { period, year, month, quarter, mode } = params;

  if (period === "monthly") {
    const dim = daysInMonth(year, month);
    const startDate = formatISODate(year, month, 1);
    const endDate = formatISODate(year, month, dim);
    const buckets: PeriodBucketSpec[] = Array.from({ length: dim }, (_, idx) => {
      const day = idx + 1;
      const iso = formatISODate(year, month, day);
      return {
        key: iso,
        label: `${day} ${MONTH_NAMES_SHORT[month - 1]} ${year}`,
        shortLabel: String(day),
        startDate: iso,
        endDate: iso,
      };
    });
    return {
      period,
      mode,
      year,
      month,
      quarter: getFiscalQuarterForMonth(month, mode),
      label: getMonthLabel(year, month),
      startDate,
      endDate,
      buckets,
    };
  }

  if (period === "quarterly") {
    const months = getQuarterMonths(year, quarter, mode);
    const first = months[0];
    const last = months[months.length - 1];
    const startDate = formatISODate(first.year, first.month, 1);
    const endDate = formatISODate(last.year, last.month, daysInMonth(last.year, last.month));
    const buckets: PeriodBucketSpec[] = months.map((m) => ({
      key: `${m.year}-${pad2(m.month)}`,
      label: getMonthLabel(m.year, m.month),
      shortLabel: MONTH_NAMES_SHORT[m.month - 1],
      startDate: formatISODate(m.year, m.month, 1),
      endDate: formatISODate(m.year, m.month, daysInMonth(m.year, m.month)),
      drillYear: m.year,
      drillMonth: m.month,
    }));
    const label =
      mode === "calendar"
        ? `Q${quarter} ${year}`
        : `Q${quarter} ${formatFiscalYearLabel(year, mode)}`;

    return {
      period,
      mode,
      year,
      month: first.month,
      quarter,
      label,
      startDate,
      endDate,
      buckets,
    };
  }

  // yearly
  const months = getYearMonths(year, mode);
  const first = months[0];
  const last = months[months.length - 1];
  const startDate = formatISODate(first.year, first.month, 1);
  const endDate = formatISODate(last.year, last.month, daysInMonth(last.year, last.month));
  const buckets: PeriodBucketSpec[] = months.map((m) => ({
    key: `${m.year}-${pad2(m.month)}`,
    label: getMonthLabel(m.year, m.month),
    shortLabel: MONTH_NAMES_SHORT[m.month - 1],
    startDate: formatISODate(m.year, m.month, 1),
    endDate: formatISODate(m.year, m.month, daysInMonth(m.year, m.month)),
    drillYear: m.year,
    drillMonth: m.month,
  }));

  return {
    period,
    mode,
    year,
    month: first.month,
    quarter: 1,
    label: formatFiscalYearLabel(year, mode),
    startDate,
    endDate,
    buckets,
  };
}

export function stepPeriod(
  params: {
    period: PeriodType;
    year: number;
    month: number;
    quarter: number;
    mode: FiscalYearMode;
  },
  delta: number,
): { year: number; month: number; quarter: number } {
  const { period, year, month, quarter } = params;

  if (period === "monthly") {
    const totalMonths = year * 12 + (month - 1) + delta;
    const nextYear = Math.floor(totalMonths / 12);
    const nextMonth = ((totalMonths % 12) + 12) % 12 + 1;
    return { year: nextYear, month: nextMonth, quarter };
  }

  if (period === "quarterly") {
    const totalQuarters = year * 4 + (quarter - 1) + delta;
    const nextYear = Math.floor(totalQuarters / 4);
    const nextQuarter = ((totalQuarters % 4) + 4) % 4 + 1;
    return { year: nextYear, month, quarter: nextQuarter };
  }

  return { year: year + delta, month, quarter };
}

export function advanceRecurringDate(
  currentDate: string,
  frequency: RecurringFrequency,
  dayOfMonth: number,
): string {
  const [yStr, mStr] = currentDate.split("-");
  let year = Number(yStr);
  let month = Number(mStr);

  if (frequency === "monthly") {
    month += 1;
    if (month > 12) {
      month -= 12;
      year += 1;
    }
  } else if (frequency === "quarterly") {
    month += 3;
    if (month > 12) {
      month -= 12;
      year += 1;
    }
  } else {
    year += 1;
  }

  const maxDay = daysInMonth(year, month);
  const day = Math.min(Math.max(1, dayOfMonth), maxDay);
  return formatISODate(year, month, day);
}

export function toYearMonth(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

export function parseYearMonth(ym: string): { year: number; month: number } {
  const [yStr, mStr] = ym.split("-");
  return {
    year: Number(yStr) || new Date().getFullYear(),
    month: Math.min(12, Math.max(1, Number(mStr) || 1)),
  };
}

export function nextYearMonth(ym: string): string {
  const { year, month } = parseYearMonth(ym);
  return month === 12 ? toYearMonth(year + 1, 1) : toYearMonth(year, month + 1);
}

export function prevYearMonth(ym: string): string {
  const { year, month } = parseYearMonth(ym);
  return month === 1 ? toYearMonth(year - 1, 12) : toYearMonth(year, month - 1);
}

export function formatYearMonthLabel(ym: string, short = false): string {
  const { year, month } = parseYearMonth(ym);
  return getMonthLabel(year, month, short);
}

/**
 * Returns true if the ISO date falls within the last 8 days of its calendar month
 * (covers end-of-month corporate paydays including early holiday payouts).
 */
export function isLateInMonth(isoDate: string): boolean {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return false;
  return d >= daysInMonth(y, m) - 7;
}

export function getActiveCycleMonth(
  anchors: Array<{ date: string; accountingMonth: string }>,
  today: string,
): { accountingMonth: string; anchorDate: string | null } {
  const todayYm = today.slice(0, 7);
  let best: { date: string; accountingMonth: string } | null = null;
  for (const anchor of anchors) {
    if (anchor.date <= today && anchor.accountingMonth >= todayYm) {
      if (!best || anchor.date > best.date || (anchor.date === best.date && anchor.accountingMonth > best.accountingMonth)) {
        best = anchor;
      }
    }
  }
  if (best && best.accountingMonth > todayYm) {
    return { accountingMonth: best.accountingMonth, anchorDate: best.date };
  }
  return { accountingMonth: todayYm, anchorDate: null };
}

export function inferDefaultAccountingMonth(params: {
  date: string;
  type: EntryType;
  categoryName?: string;
  anchors: Array<{ date: string; accountingMonth: string }>;
}): { accountingMonth: string; startsCycle: boolean } {
  const { date, type, categoryName, anchors } = params;
  const calMonth = date.slice(0, 7);
  const nextMonth = nextYearMonth(calMonth);

  if (
    type === "income" &&
    categoryName &&
    /salary/i.test(categoryName) &&
    isLateInMonth(date)
  ) {
    return { accountingMonth: nextMonth, startsCycle: true };
  }

  const matchingAnchor = anchors.find(
    (a) => a.accountingMonth === nextMonth && a.date <= date,
  );
  if (matchingAnchor) {
    return { accountingMonth: nextMonth, startsCycle: false };
  }

  return { accountingMonth: calMonth, startsCycle: false };
}

export function getPeriodMonths(spec: PeriodSpec): string[] {
  if (spec.period === "monthly") {
    return [toYearMonth(spec.year, spec.month)];
  }
  if (spec.period === "quarterly") {
    return getQuarterMonths(spec.year, spec.quarter, spec.mode).map((m) =>
      toYearMonth(m.year, m.month),
    );
  }
  return getYearMonths(spec.year, spec.mode).map((m) =>
    toYearMonth(m.year, m.month),
  );
}

export function buildDailyBucketsWithRollover(
  year: number,
  month: number,
  minRolloverDate: string | null,
): PeriodBucketSpec[] {
  const monthStartIso = formatISODate(year, month, 1);
  const buckets: PeriodBucketSpec[] = [];

  if (minRolloverDate && minRolloverDate < monthStartIso) {
    const [ry, rm, rd] = minRolloverDate.split("-").map(Number);
    if (ry && rm && rd) {
      const startMs = Date.UTC(ry, rm - 1, rd);
      const endMs = Date.UTC(year, month - 1, 1);
      const diffDays = Math.round((endMs - startMs) / 86_400_000);
      const cappedDays = Math.min(14, Math.max(0, diffDays));
      const actualStartMs = endMs - cappedDays * 86_400_000;
      for (let t = actualStartMs; t < endMs; t += 86_400_000) {
        const dt = new Date(t);
        const y = dt.getUTCFullYear();
        const m = dt.getUTCMonth() + 1;
        const d = dt.getUTCDate();
        const iso = formatISODate(y, m, d);
        buckets.push({
          key: iso,
          label: `${d} ${MONTH_NAMES_SHORT[m - 1]} ${y}`,
          shortLabel: `${d} ${MONTH_NAMES_SHORT[m - 1]}`,
          startDate: iso,
          endDate: iso,
        });
      }
    }
  }

  const dim = daysInMonth(year, month);
  for (let day = 1; day <= dim; day++) {
    const iso = formatISODate(year, month, day);
    buckets.push({
      key: iso,
      label: `${day} ${MONTH_NAMES_SHORT[month - 1]} ${year}`,
      shortLabel: String(day),
      startDate: iso,
      endDate: iso,
    });
  }

  return buckets;
}
