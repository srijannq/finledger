const inrWholeFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 0,
});

const inrDecimalFormatter = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(
  paise: number,
  options: { compact?: boolean; showSign?: boolean; decimals?: boolean } = {},
): string {
  const { compact = false, showSign = false, decimals = false } = options;
  const isNegative = paise < 0;
  const absRupees = Math.abs(paise) / 100;
  const sign = isNegative ? "-" : showSign && paise > 0 ? "+" : "";

  if (compact) {
    if (absRupees >= 1_00_00_000) {
      const val = (absRupees / 1_00_00_000).toFixed(2).replace(/\.00$/, "");
      return `${sign}₹${val}Cr`;
    }
    if (absRupees >= 1_00_000) {
      const val = (absRupees / 1_00_000).toFixed(2).replace(/\.00$/, "");
      return `${sign}₹${val}L`;
    }
    if (absRupees >= 1_000) {
      const val = (absRupees / 1_000).toFixed(1).replace(/\.0$/, "");
      return `${sign}₹${val}K`;
    }
    return `${sign}₹${inrWholeFormatter.format(Math.round(absRupees))}`;
  }

  const hasFraction = Math.abs(paise) % 100 !== 0;
  const formatted =
    decimals || hasFraction
      ? inrDecimalFormatter.format(absRupees)
      : inrWholeFormatter.format(Math.round(absRupees));

  return `${sign}₹${formatted}`;
}

export function parseINRToPaise(input: string | number): number | null {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input <= 0) return null;
    return Math.round(input * 100);
  }
  const cleaned = input.replace(/[₹,\s]/g, "").trim();
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.round(parsed * 100);
}

export function paiseToRupeeInput(paise: number): string {
  if (paise <= 0) return "";
  const rupees = paise / 100;
  return paise % 100 === 0 ? String(rupees) : rupees.toFixed(2);
}

export function formatDisplayDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}
