import { useEffect, useState } from "react";
import { formatINR } from "../../shared/format.ts";
import type { AnalyticsBucket, PeriodType } from "../../shared/types.ts";

interface CashflowChartProps {
  buckets: AnalyticsBucket[];
  period: PeriodType;
  loading?: boolean;
  dataKey?: string;
  onDrillDown?: (year: number, month: number) => void;
}

const SKELETON_HEIGHTS = [0.42, 0.72, 0.55, 0.85, 0.38, 0.68, 0.5, 0.78, 0.45, 0.64, 0.82, 0.48, 0.6, 0.35];

export function CashflowChart({
  buckets,
  period,
  loading = false,
  dataKey,
  onDrillDown,
}: CashflowChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoveredIdx(null);
  }, [loading, dataKey]);

  const hasData = buckets.some((b) => b.incomePaise > 0 || b.expensePaise > 0);
  const rawMax = Math.max(
    100_000, // minimum ₹1,000 scale when empty
    ...buckets.flatMap((b) => [b.incomePaise, b.expensePaise]),
  );

  // Clean rounded ceiling for Y-axis ticks
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const niceMax = Math.ceil((rawMax * 1.1) / magnitude) * magnitude;

  const width = 760;
  const height = 280;
  const padLeft = 64;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    ratio,
    value: Math.round(niceMax * ratio),
    y: padTop + plotH * (1 - ratio),
  }));

  const count = Math.max(1, buckets.length);
  const slotW = plotW / count;
  const barGap = count > 20 ? 1.5 : 4;
  const maxBarW = period === "monthly" ? 9 : period === "yearly" ? 18 : 34;
  const barW = Math.max(3, Math.min(maxBarW, (slotW - barGap * 3) / 2));

  const activeBucket = hoveredIdx !== null ? buckets[hoveredIdx] : null;
  const showDrillHint = period !== "monthly" && Boolean(onDrillDown);

  return (
    <div className="surface-panel rounded-2xl p-5 sm:p-6 flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="font-display text-[18px] font-bold tracking-tight text-[#F4F6F8]">
            Income vs expenses
          </h2>
          <p className="text-[13px] text-[#9BA5B4] mt-0.5">
            {showDrillHint
              ? "Click any month bar to open its daily breakdown"
              : "Daily cashflow across the selected month"}
          </p>
        </div>

        <div className="flex items-center gap-4 text-[13px] text-[#9BA5B4]">
          <span className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" />
            Income
          </span>
          <span className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#F43F5E]" />
            Expenses
          </span>
        </div>
      </div>

      {/* Interactive readout strip on hover/tap or summary */}
      <div className="min-h-[28px] mb-2 flex flex-wrap items-center justify-between gap-2 text-[13px]">
        {loading ? (
          <span className="inline-flex items-center gap-2 text-[#9BA5B4]">
            <span className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse" />
            Loading cashflow data...
          </span>
        ) : activeBucket ? (
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span className="font-medium text-[#F4F6F8]">{activeBucket.label}</span>
            <span className="text-[#10B981]">
              In {formatINR(activeBucket.incomePaise)}
            </span>
            <span className="text-[#F43F5E]">
              Out {formatINR(activeBucket.expensePaise)}
            </span>
            <span className="text-[#9BA5B4]">
              Net {formatINR(activeBucket.netPaise, { showSign: true })}
            </span>
          </div>
        ) : (
          <span className="text-[#737F91]">
            {hasData
              ? "Hover or tap a bar for exact figures"
              : "No entries recorded in this period yet"}
          </span>
        )}
      </div>

      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto select-none"
          role="img"
          aria-label="Income versus expenses bar chart"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {/* Y-axis gridlines & labels */}
          {yTicks.map((tick) => (
            <g key={tick.ratio}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={tick.y}
                y2={tick.y}
                stroke="rgba(255,255,255,0.06)"
                strokeDasharray={tick.ratio === 0 ? undefined : "3 4"}
              />
              {!loading && (
                <text
                  x={padLeft - 10}
                  y={tick.y + 4}
                  textAnchor="end"
                  fill="#737F91"
                  fontSize="13"
                  className="tabular-nums"
                >
                  {tick.value === 0 ? "₹0" : formatINR(tick.value, { compact: true })}
                </text>
              )}
            </g>
          ))}

          {/* Bars or Skeleton Wave */}
          {loading ? (
            <g aria-busy="true" aria-label="Loading chart bars">
              {(() => {
                const skCount = period === "quarterly" ? 3 : period === "yearly" ? 12 : 14;
                const skSlotW = plotW / skCount;
                const skGap = skCount > 20 ? 1.5 : 4;
                const skMaxBarW = period === "monthly" ? 12 : period === "yearly" ? 18 : 34;
                const skBarW = Math.max(4, Math.min(skMaxBarW, (skSlotW - skGap * 3) / 2));
                const baseY = padTop + plotH;

                return Array.from({ length: skCount }, (_, idx) => {
                  const centerX = padLeft + idx * skSlotW + skSlotW / 2;
                  const h1 = plotH * SKELETON_HEIGHTS[idx % SKELETON_HEIGHTS.length];
                  const h2 = plotH * SKELETON_HEIGHTS[(idx + 5) % SKELETON_HEIGHTS.length];
                  const delayMs = idx * 65;
                  return (
                    <g key={idx}>
                      <rect
                        x={centerX - skBarW - skGap / 2}
                        y={baseY - h1}
                        width={skBarW}
                        height={h1}
                        rx={Math.min(4, skBarW / 2)}
                        fill="rgba(148, 163, 184, 0.22)"
                        className="chart-bar-pulse"
                        style={{ animationDelay: `${delayMs}ms` }}
                      />
                      <rect
                        x={centerX + skGap / 2}
                        y={baseY - h2}
                        width={skBarW}
                        height={h2}
                        rx={Math.min(4, skBarW / 2)}
                        fill="rgba(148, 163, 184, 0.16)"
                        className="chart-bar-pulse"
                        style={{ animationDelay: `${delayMs + 120}ms` }}
                      />
                    </g>
                  );
                });
              })()}
            </g>
          ) : (
            <g key={dataKey ?? "bars"}>
              {buckets.map((bucket, idx) => {
                const centerX = padLeft + idx * slotW + slotW / 2;
                const incH = (bucket.incomePaise / niceMax) * plotH;
                const expH = (bucket.expensePaise / niceMax) * plotH;
                const incX = centerX - barW - barGap / 2;
                const expX = centerX + barGap / 2;
                const baseY = padTop + plotH;
                const isHovered = hoveredIdx === idx;
                const canDrill = Boolean(
                  onDrillDown && bucket.drillYear && bucket.drillMonth,
                );
                const riseDelay = `${Math.min(idx * 12, 180)}ms`;

                // Show every X label for quarterly/yearly; for monthly show start, every 5th calendar day, and end
                const calDay = Number(bucket.shortLabel);
                const showXLabel =
                  period !== "monthly" ||
                  idx === 0 ||
                  idx === buckets.length - 1 ||
                  (Number.isInteger(calDay) &&
                    ((calDay === 1 && idx >= 3) || (calDay > 1 && calDay % 5 === 0)));

                return (
                  <g
                    key={bucket.key}
                    className={canDrill ? "cursor-pointer" : "cursor-default"}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onClick={() => {
                      setHoveredIdx(idx);
                      if (canDrill && bucket.drillYear && bucket.drillMonth) {
                        onDrillDown?.(bucket.drillYear, bucket.drillMonth);
                      }
                    }}
                  >
                    {/* Invisible hit target */}
                    <rect
                      x={padLeft + idx * slotW}
                      y={padTop}
                      width={slotW}
                      height={plotH + padBottom}
                      fill={isHovered ? "rgba(255,255,255,0.03)" : "transparent"}
                      rx={4}
                    />

                    {/* Income bar */}
                    {bucket.incomePaise > 0 && (
                      <rect
                        x={incX}
                        y={baseY - Math.max(3, incH)}
                        width={barW}
                        height={Math.max(3, incH)}
                        rx={Math.min(4, barW / 2)}
                        fill="#10B981"
                        opacity={hoveredIdx === null || isHovered ? 1 : 0.45}
                        className="bar-transition bar-rise"
                        style={{ animationDelay: riseDelay }}
                      />
                    )}

                    {/* Expense bar */}
                    {bucket.expensePaise > 0 && (
                      <rect
                        x={expX}
                        y={baseY - Math.max(3, expH)}
                        width={barW}
                        height={Math.max(3, expH)}
                        rx={Math.min(4, barW / 2)}
                        fill="#F43F5E"
                        opacity={hoveredIdx === null || isHovered ? 1 : 0.45}
                        className="bar-transition bar-rise"
                        style={{ animationDelay: riseDelay }}
                      />
                    )}

                    {showXLabel && (
                      <text
                        x={centerX}
                        y={height - 10}
                        textAnchor="middle"
                        fill={isHovered ? "#F4F6F8" : "#737F91"}
                        fontSize="13"
                        className="tabular-nums"
                      >
                        {bucket.shortLabel}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
