import React, { useState } from 'react';
import { Flame, Lock, TrendingUp } from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DashboardPayload, DashboardPeriod } from '../../shared/types';
import { OKABE_ITO, getChartTheme } from './chartTheme';

interface TrendProps {
  data: DashboardPayload;
  hseOnly: boolean;
  isDark: boolean;
  selectedPeriod: DashboardPeriod;
  onDrillPeriod: (period: DashboardPeriod) => void;
}

export const EngagementTrendChart: React.FC<TrendProps> = ({
  data,
  hseOnly,
  isDark,
  selectedPeriod,
  onDrillPeriod,
}) => {
  const ct = getChartTheme(isDark);
  const visibleTrends = data.trends.filter((t) => !t.isSuppressed);
  const totalTrendN = visibleTrends.reduce((s, t) => s + (t.responseCount ?? 0), 0);

  const chartData = data.trends.map((t) => {
    if (t.isSuppressed) {
      return {
        period: t.period,
        label: t.label,
        isSuppressed: true,
        n: null as number | null,
        primaryMean: null as number | null,
        ciLower: null as number | null,
        ciBandSpan: null as number | null,
        ciUpper: null as number | null,
        secondaryMean: null as number | null,
      };
    }
    const primaryCI = hseOnly ? t.safety : t.overallEngagement;
    const secondaryCI = hseOnly ? t.welfareFacilities : t.safety;
    const lo = primaryCI ? Math.max(1, primaryCI.lower) : null;
    const hi = primaryCI ? Math.min(5, primaryCI.upper) : null;
    return {
      period: t.period,
      label: t.label,
      isSuppressed: false,
      n: t.responseCount,
      primaryMean: primaryCI?.mean ?? null,
      ciLower: lo,
      ciBandSpan: lo !== null && hi !== null ? Math.max(0, hi - lo) : null,
      ciUpper: hi,
      secondaryMean: secondaryCI?.mean ?? null,
    };
  });

  // Initiative markers keyed to month labels on X-axis from real trend periods
  const periodLabelByMonth = new Map(data.trends.map((t) => [t.period, t.label]));
  const markerMonths = new Map<string, string[]>();
  for (const item of data.initiatives) {
    const lbl = periodLabelByMonth.get(item.initiative.launchMonth);
    if (!lbl) continue;
    const arr = markerMonths.get(lbl) ?? [];
    arr.push(item.initiative.title.split(' ')[0]);
    markerMonths.set(lbl, arr);
  }

  const trendReady = visibleTrends.length >= 1;
  const multiCycleTrend = visibleTrends.length >= 2;
  const isSmallTrend = totalTrendN > 0 && totalTrendN < 5;
  const first = visibleTrends[0];
  const last = visibleTrends[visibleTrends.length - 1];
  const firstScore = hseOnly ? first?.safety?.mean : first?.overallEngagement?.mean;
  const lastScore = hseOnly ? last?.safety?.mean : last?.overallEngagement?.mean;
  const netDelta =
    multiCycleTrend && firstScore !== undefined && lastScore !== undefined
      ? lastScore - firstScore
      : null;

  const whatThisMeans = !trendReady
    ? `Not enough responses yet: no cycle meets k=${data.minGroupSize}.`
    : !multiCycleTrend
    ? `1 cycle recorded (${first.label}, ${hseOnly ? 'Safety' : 'Engagement'} ${firstScore?.toFixed(2) ?? '—'}, n=${first.responseCount}). Trend line over time connects once a second cycle is submitted.${isSmallTrend ? ' Small sample, interpret with care.' : ''}`
    : netDelta !== null
    ? `${hseOnly ? 'Site safety' : 'Overall engagement'} moved ${
        netDelta >= 0 ? 'up' : 'down'
      } by ${netDelta >= 0 ? '+' : ''}${netDelta.toFixed(2)} pts from ${first.label} (${firstScore?.toFixed(2)}) to ${last.label} (${lastScore?.toFixed(2)}); shaded band shows 95% confidence interval.${isSmallTrend ? ' Small sample, interpret with care.' : ''}`
    : `Showing ${visibleTrends.length} published period(s) within your selected scope.${isSmallTrend ? ' Small sample, interpret with care.' : ''}`;

  return (
    <section
      aria-label="Engagement Trend Chart"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <TrendingUp className="h-4 w-4 text-[#0072B2] dark:text-[#56B4E9]" />
            <span>
              {hseOnly
                ? 'Safety & Welfare Trend (95% CI & Initiative Markers)'
                : 'Engagement Trend (95% CI Band & HR Initiative Markers)'}
            </span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Click a published period to filter · Vertical dashed lines mark HR initiative launches (shown with &ge; 2 eligible periods)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4" style={{ backgroundColor: OKABE_ITO.blue }} />
            {hseOnly ? 'Safety' : 'Engagement'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-4 rounded-xs opacity-35"
              style={{ backgroundColor: OKABE_ITO.skyBlue }}
            />
            95% CI Band
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-4 border-t-2 border-dashed"
              style={{ borderColor: OKABE_ITO.bluishGreen }}
            />
            {hseOnly ? 'Welfare' : 'Safety'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-3 w-0.5 border-l-2 border-dashed"
              style={{ borderColor: OKABE_ITO.purple }}
            />
            HR Initiative
          </span>
        </div>
      </div>

      {!trendReady ? (
        <div className="mt-4 flex h-56 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 text-center text-xs font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-400">
          <span>Not enough responses yet</span>
          <span className="mt-1 font-normal text-[11px]">
            Trends display once at least one cycle has k&ge;{data.minGroupSize} responses.
          </span>
        </div>
      ) : (
        <div className="mt-4 h-64 w-full sm:h-72">
          <ResponsiveContainer width="100%" height={272}>
            <ComposedChart
              data={chartData}
              margin={{ top: 18, right: 16, left: -12, bottom: 4 }}
              onClick={(state) => {
                const payload = (
                  state as {
                    activePayload?: Array<{ payload?: (typeof chartData)[number] }>;
                  }
                )?.activePayload?.[0]?.payload;
                if (payload && !payload.isSuppressed) {
                  const next = payload.period as DashboardPeriod;
                  onDrillPeriod(selectedPeriod === next ? 'All' : next);
                }
              }}
            >
              <CartesianGrid stroke={ct.gridStroke} strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                stroke={ct.axisStroke}
                tick={{ fill: ct.tickFill, fontSize: 11 }}
              />
              <YAxis
                domain={[1, 5]}
                ticks={[1, 2, 3, 4, 5]}
                stroke={ct.axisStroke}
                tick={{ fill: ct.tickFill, fontSize: 11 }}
                tickFormatter={(v: number) => v.toFixed(1)}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: ct.tooltipBg,
                  borderColor: ct.tooltipBorder,
                  color: ct.tooltipText,
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]?.payload as (typeof chartData)[number];
                  if (row.isSuppressed) {
                    return (
                      <div
                        className="rounded-lg border p-2.5 text-xs shadow-md"
                        style={{
                          backgroundColor: ct.tooltipBg,
                          borderColor: ct.tooltipBorder,
                          color: ct.tooltipText,
                        }}
                      >
                        <div className="font-bold">{row.label}</div>
                        <div className="mt-1 text-slate-500">Not enough responses yet</div>
                      </div>
                    );
                  }
                  return (
                    <div
                      className="rounded-lg border p-2.5 text-xs shadow-md"
                      style={{
                        backgroundColor: ct.tooltipBg,
                        borderColor: ct.tooltipBorder,
                        color: ct.tooltipText,
                      }}
                    >
                      <div className="font-bold">
                        {row.label} (n = {row.n})
                      </div>
                      <div className="mt-1 font-mono tabular-nums">
                        {hseOnly ? 'Safety' : 'Engagement'}:{' '}
                        <strong>{row.primaryMean?.toFixed(2)}</strong>
                      </div>
                      <div className="font-mono text-[11px] opacity-80 tabular-nums">
                        95% CI: {row.ciLower?.toFixed(2)} – {row.ciUpper?.toFixed(2)}
                      </div>
                      {row.secondaryMean !== null && (
                        <div className="mt-0.5 font-mono text-[11px] tabular-nums">
                          {hseOnly ? 'Welfare' : 'Safety'}: {row.secondaryMean.toFixed(2)}
                        </div>
                      )}
                    </div>
                  );
                }}
              />

              {/* Initiative Vertical Markers */}
              {Array.from(markerMonths.entries()).map(([mLabel, names]) => (
                <ReferenceLine
                  key={mLabel}
                  x={mLabel}
                  stroke={OKABE_ITO.purple}
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `Init ×${names.length}`,
                    position: 'top',
                    fill: OKABE_ITO.purple,
                    fontSize: 10,
                    fontWeight: 600,
                  }}
                />
              ))}

              {/* Shaded 95% CI Band via stacked base + span */}
              <Area
                type="monotone"
                dataKey="ciLower"
                stackId="ci"
                stroke="none"
                fill="transparent"
                connectNulls={false}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="ciBandSpan"
                stackId="ci"
                stroke="none"
                fill={ct.bandFill}
                fillOpacity={isDark ? 0.24 : 0.2}
                connectNulls={false}
                isAnimationActive={false}
              />

              <Line
                type="monotone"
                dataKey="primaryMean"
                stroke={OKABE_ITO.blue}
                strokeWidth={2.5}
                dot={{ r: 4, fill: OKABE_ITO.blue, strokeWidth: 1.5, stroke: ct.surfaceBg }}
                activeDot={{ r: 6 }}
                connectNulls={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="secondaryMean"
                stroke={OKABE_ITO.bluishGreen}
                strokeWidth={2}
                strokeDasharray="5 3"
                dot={{ r: 3.5, fill: OKABE_ITO.bluishGreen }}
                connectNulls={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
        <span className="flex flex-wrap items-center gap-2 font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          <span>
            {!trendReady
              ? 'Not enough responses yet'
              : `Responses: n = ${totalTrendN} across ${visibleTrends.length} published cycle(s)`}
          </span>
          {trendReady && isSmallTrend && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
              Small sample, interpret with care
            </span>
          )}
        </span>
        <span className="text-slate-600 dark:text-slate-300">
          <strong>What this means:</strong> {whatThisMeans}
        </span>
      </div>
    </section>
  );
};

interface HeatmapProps {
  data: DashboardPayload;
  isDark: boolean;
  selectedSite: string;
  selectedDept: string;
  onDrillSite: (site: string) => void;
  onDrillDept: (dept: string) => void;
}

function heatCellClasses(mean: number): string {
  if (mean >= 4.0) {
    return 'bg-[#009E73]/18 text-[#006B4E] dark:bg-[#009E73]/30 dark:text-emerald-200';
  }
  if (mean >= 3.5) {
    return 'bg-[#0072B2]/14 text-[#004F7D] dark:bg-[#0072B2]/30 dark:text-sky-200';
  }
  if (mean >= 3.1) {
    return 'bg-[#E69F00]/20 text-[#8A5B00] dark:bg-[#E69F00]/30 dark:text-amber-200';
  }
  return 'bg-[#D55E00]/20 text-[#963F00] dark:bg-[#D55E00]/35 dark:text-orange-200';
}

export const DriverHeatmap: React.FC<HeatmapProps> = ({
  data,
  selectedSite,
  selectedDept,
  onDrillSite,
  onDrillDept,
}) => {
  const defaultMode =
    data.heatmap.bySite.length <= 1 && data.heatmap.byDepartment.length > 1
      ? 'department'
      : 'site';
  const [groupBy, setGroupBy] = useState<'site' | 'department'>(defaultMode);

  const rows =
    groupBy === 'site' ? data.heatmap.bySite : data.heatmap.byDepartment;
  const dims = data.heatmap.dimensions;
  const visibleRows = rows.filter((r) => !r.isSuppressed);
  const totalHeatmapN = visibleRows.reduce((s, r) => s + (r.responseCount ?? 0), 0);

  let lowestCell: { group: string; dim: string; mean: number } | null = null;
  for (const r of visibleRows) {
    for (const c of r.cells) {
      if (!c.isSuppressed && c.mean !== null) {
        if (!lowestCell || c.mean < lowestCell.mean) {
          lowestCell = { group: r.label, dim: c.dimensionLabel, mean: c.mean };
        }
      }
    }
  }

  const whatThisMeans =
    visibleRows.length === 0
      ? 'Not enough responses: all rows in this heatmap are hidden to satisfy k-anonymity and complementary suppression.'
      : lowestCell
      ? `Lowest hotspot is ${lowestCell.group} on ${lowestCell.dim} (${lowestCell.mean.toFixed(2)}/5); ${rows.length - visibleRows.length} small or complementary group(s) show "Not enough responses".`
      : `Comparing ${visibleRows.length} published groups across ${dims.length} drivers.`;

  return (
    <section
      aria-label="Driver Heatmap"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Flame className="h-4 w-4 text-[#D55E00]" />
            <span>
              {groupBy === 'site' ? 'Sites' : 'Departments'} vs Engagement Drivers Heatmap
            </span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Scroll sideways on narrow screens · Tap a published row name to drill down
          </p>
        </div>

        <div
          role="group"
          aria-label="Heatmap grouping"
          className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
        >
          <button
            type="button"
            id="heatmap-by-site"
            onClick={() => setGroupBy('site')}
            className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition ${
              groupBy === 'site'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            By Site ({data.heatmap.bySite.length})
          </button>
          <button
            type="button"
            id="heatmap-by-dept"
            onClick={() => setGroupBy('department')}
            className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition ${
              groupBy === 'department'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            By Department ({data.heatmap.byDepartment.length})
          </button>
        </div>
      </div>

      {/* Horizontal scroll wrapper on mobile/tablet */}
      <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full min-w-[780px] border-collapse text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
            <tr>
              <th className="sticky left-0 z-10 min-w-[146px] border-r border-slate-200 bg-slate-50 px-2.5 py-2 font-semibold dark:border-slate-800 dark:bg-slate-950">
                {groupBy === 'site' ? 'Site' : 'Department'} (n)
              </th>
              {dims.map((d) => (
                <th key={d.key} className="min-w-[66px] px-1.5 py-2 text-center font-semibold leading-tight">
                  {d.shortLabel}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((row) => {
              const isSelected =
                groupBy === 'site' ? selectedSite === row.key : selectedDept === row.key;
              return (
                <tr
                  key={row.key}
                  className={
                    isSelected ? 'bg-sky-50/70 dark:bg-sky-950/30' : ''
                  }
                >
                  <th
                    scope="row"
                    className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-2 font-semibold text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {row.isSuppressed ? (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">{row.label}</span>
                        {groupBy === 'department' && row.groupName && (
                          <div className="text-[9px] font-medium uppercase tracking-wider text-slate-400">
                            {row.groupName}
                          </div>
                        )}
                      </div>
                    ) : row.isRollupBucket ? (
                      <div className="flex w-full items-center justify-between gap-2 text-left">
                        <div className="min-w-0">
                          <span className="truncate text-indigo-700 dark:text-indigo-300">{row.label}</span>
                          {row.groupName && (
                            <div className="text-[9px] font-medium uppercase tracking-wider text-slate-400">
                              Small-dept group rollup
                            </div>
                          )}
                        </div>
                        <span className="font-mono text-[10px] font-normal text-slate-500 dark:text-slate-400">
                          n={row.responseCount}
                        </span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (groupBy === 'site') {
                            onDrillSite(selectedSite === row.key ? 'All' : row.key);
                          } else {
                            onDrillDept(selectedDept === row.key ? 'All' : row.key);
                          }
                        }}
                        className="flex w-full items-center justify-between gap-2 text-left hover:text-[#0072B2] dark:hover:text-[#56B4E9]"
                      >
                        <div className="min-w-0">
                          <span className="block truncate">{row.label}</span>
                          {groupBy === 'department' && row.groupName && (
                            <span className="block text-[9px] font-medium uppercase tracking-wider text-slate-400">
                              {row.groupName}
                            </span>
                          )}
                        </div>
                        <span className="text-right font-mono text-[10px] font-normal text-slate-500 dark:text-slate-400">
                          n={row.responseCount}
                          {row.responseCount !== null && row.responseCount > 0 && row.responseCount < 5 && (
                            <span className="block font-sans text-[9px] font-semibold text-amber-700 dark:text-amber-300">
                              Small sample
                            </span>
                          )}
                        </span>
                      </button>
                    )}
                  </th>

                  {row.isSuppressed ? (
                    <td
                      colSpan={dims.length}
                      className="bg-slate-50 px-3 py-2 text-slate-500 dark:bg-slate-950/50 dark:text-slate-400"
                    >
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                        <Lock className="h-3 w-3" />
                        <span>
                          Not enough responses (
                          {row.suppressionReason === 'complementary'
                            ? 'complementary suppression'
                            : `below k=${data.minGroupSize}`}
                          )
                        </span>
                      </span>
                    </td>
                  ) : (
                    row.cells.map((cell) => (
                      <td
                        key={cell.dimension}
                        className={`px-2 py-2 text-center font-mono font-semibold tabular-nums ${
                          cell.mean !== null ? heatCellClasses(cell.mean) : ''
                        }`}
                        title={`${row.label} · ${cell.dimensionLabel}: ${cell.mean?.toFixed(2) ?? 'Not enough responses'}`}
                      >
                        {cell.isSuppressed || cell.mean === null
                          ? 'Not enough'
                          : cell.mean.toFixed(2)}
                      </td>
                    ))
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
        <span className="flex flex-wrap items-center gap-2 font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          <span>
            {visibleRows.length === 0
              ? 'Not enough responses'
              : `Responses: n = ${totalHeatmapN} across ${visibleRows.length} published ${groupBy === 'site' ? 'sites' : 'departments'}`}
          </span>
          {visibleRows.some((r) => r.responseCount !== null && r.responseCount > 0 && r.responseCount < 5) && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
              Small sample, interpret with care
            </span>
          )}
        </span>
        <span className="text-slate-600 dark:text-slate-300">
          <strong>What this means:</strong> {whatThisMeans}
        </span>
      </div>
    </section>
  );
};
