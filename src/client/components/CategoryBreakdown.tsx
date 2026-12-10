import { useState } from "react";
import { formatINR } from "../../shared/format.ts";
import type { CategoryBreakdownItem, EntryType } from "../../shared/types.ts";

interface CategoryBreakdownProps {
  expenseCategories: CategoryBreakdownItem[];
  incomeCategories: CategoryBreakdownItem[];
  loading?: boolean;
  dataKey?: string;
}

export function CategoryBreakdown({
  expenseCategories,
  incomeCategories,
  loading = false,
  dataKey,
}: CategoryBreakdownProps) {
  const [mode, setMode] = useState<EntryType>("expense");
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const items = mode === "expense" ? expenseCategories : incomeCategories;
  const totalPaise = items.reduce((sum, i) => sum + i.totalPaise, 0);

  const radius = 56;
  const strokeWidth = 14;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;
  const segments = items.map((item) => {
    const fraction = totalPaise > 0 ? item.totalPaise / totalPaise : 0;
    const dashLength = fraction * circumference;
    const offset = cumulativeOffset;
    cumulativeOffset += dashLength;
    return { ...item, dashLength, offset };
  });

  const hoveredItem = hoveredId ? items.find((i) => i.categoryId === hoveredId) : null;

  return (
    <div className="surface-panel rounded-2xl p-5 sm:p-6 flex flex-col">
      <div className="flex items-center justify-between gap-3 mb-5">
        <h2 className="font-display text-[18px] font-bold tracking-tight text-[#F4F6F8]">
          By category
        </h2>

        <div
          role="tablist"
          aria-label="Category breakdown type"
          className="inline-flex rounded-xl bg-[#161B22] p-1 border border-white/[0.08]"
        >
          {(["expense", "income"] as const).map((t) => {
            const active = mode === t;
            return (
              <button
                key={t}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => {
                  setMode(t);
                  setHoveredId(null);
                }}
                className={`btn-transition px-3 py-1 rounded-lg text-[13px] font-medium cursor-pointer ${
                  active
                    ? "bg-[#0F1217] text-[#F4F6F8]"
                    : "text-[#9BA5B4] hover:text-[#F4F6F8]"
                }`}
              >
                {t === "expense" ? "Expenses" : "Income"}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading category breakdown">
          <div className="flex items-center justify-center py-1">
            <div className="relative w-36 h-36 flex items-center justify-center">
              <svg viewBox="0 0 144 144" className="w-36 h-36 -rotate-90">
                <circle
                  cx="72"
                  cy="72"
                  r={radius}
                  fill="none"
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth={strokeWidth}
                />
                <circle
                  cx="72"
                  cy="72"
                  r={radius}
                  fill="none"
                  stroke="rgba(148,163,184,0.2)"
                  strokeWidth={strokeWidth}
                  strokeDasharray={`${circumference * 0.62} ${circumference}`}
                  className="animate-pulse"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5">
                <div className="h-3 w-10 rounded skeleton-shimmer" />
                <div className="h-4 w-14 rounded skeleton-shimmer" />
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {Array.from({ length: 4 }, (_, idx) => (
              <div key={idx}>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="h-3.5 w-24 rounded skeleton-shimmer" />
                  <div className="h-3.5 w-16 rounded skeleton-shimmer" />
                </div>
                <div className="h-1.5 rounded-full skeleton-shimmer" />
              </div>
            ))}
          </div>
        </div>
      ) : items.length === 0 ? (
        <div
          key={`${dataKey ?? "cat"}-${mode}`}
          className="content-reveal flex-1 flex flex-col items-center justify-center py-12 text-center"
        >
          <p className="text-[15px] text-[#9BA5B4]">
            No {mode === "expense" ? "expenses" : "income"} recorded in this period.
          </p>
        </div>
      ) : (
        <div key={`${dataKey ?? "cat"}-${mode}`} className="content-reveal flex flex-col gap-5">
          {/* Donut Ring */}
          <div className="flex items-center justify-center py-1">
            <div className="relative w-36 h-36 flex items-center justify-center">
              <svg viewBox="0 0 144 144" className="w-36 h-36 -rotate-90">
                <circle
                  cx="72"
                  cy="72"
                  r={radius}
                  fill="none"
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth={strokeWidth}
                />
                {segments.map((seg) => (
                  <circle
                    key={seg.categoryId}
                    cx="72"
                    cy="72"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={strokeWidth}
                    strokeDasharray={`${seg.dashLength} ${circumference}`}
                    strokeDashoffset={-seg.offset}
                    opacity={
                      hoveredId === null || hoveredId === seg.categoryId ? 1 : 0.35
                    }
                    className="bar-transition cursor-pointer"
                    onMouseEnter={() => setHoveredId(seg.categoryId)}
                    onMouseLeave={() => setHoveredId(null)}
                  />
                ))}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3 pointer-events-none">
                <span className="text-[13px] text-[#9BA5B4] truncate max-w-[96px]">
                  {hoveredItem ? hoveredItem.name : "Total"}
                </span>
                <span className="font-display text-[15px] font-bold text-[#F4F6F8] tabular-nums">
                  {formatINR(hoveredItem ? hoveredItem.totalPaise : totalPaise, {
                    compact: true,
                  })}
                </span>
              </div>
            </div>
          </div>

          {/* Ranked Category List */}
          <div className="space-y-3">
            {items.slice(0, 6).map((item) => (
              <div
                key={item.categoryId}
                onMouseEnter={() => setHoveredId(item.categoryId)}
                onMouseLeave={() => setHoveredId(null)}
                className="group cursor-default"
              >
                <div className="flex items-center justify-between gap-2 text-[13px] mb-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="text-[#F4F6F8] font-medium truncate">
                      {item.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span className="text-[#F4F6F8] font-medium">
                      {formatINR(item.totalPaise)}
                    </span>
                    <span className="text-[#737F91] w-11 text-right">
                      {item.percentage.toFixed(0)}%
                    </span>
                  </div>
                </div>
                <div className="h-1.5 rounded-full bg-[#161B22] overflow-hidden">
                  <div
                    className="h-full rounded-full bar-transition"
                    style={{
                      width: `${Math.min(100, item.percentage)}%`,
                      backgroundColor: item.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
