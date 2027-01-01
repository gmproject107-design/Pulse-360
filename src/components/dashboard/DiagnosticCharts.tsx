import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Crosshair,
  MessageSquareText,
  Target,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { SHORT_DIMENSION_LABELS, getShortDeptName } from '../../server/orgData';
import type { DashboardPayload, DriverCorrelation } from '../../shared/types';
import { OKABE_ITO, getChartTheme } from './chartTheme';

const ChartFooter: React.FC<{
  responsesLabel: string;
  meaning: string;
  smallSample?: boolean;
}> = ({ responsesLabel, meaning, smallSample }) => (
  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
    <span className="flex flex-wrap items-center gap-2 font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300">
      <span>{responsesLabel}</span>
      {smallSample && (
        <span className="rounded bg-amber-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
          Small sample, interpret with care
        </span>
      )}
    </span>
    <span className="text-slate-600 dark:text-slate-300">
      <strong>What this means:</strong> {meaning}
    </span>
  </div>
);

const SuppressedCardBody: React.FC<{ minGroupSize: number }> = ({ minGroupSize }) => (
  <div className="mt-4 flex h-44 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 text-center text-xs font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-400">
    Not enough responses yet (below k={minGroupSize} or hidden via complementary suppression)
  </div>
);

/* 5. Diverging Stacked Bars of 1-5 Ratings per Question */
export const DivergingRatingsChart: React.FC<{
  data: DashboardPayload;
  isDark: boolean;
}> = ({ data, isDark }) => {
  const ct = getChartTheme(isDark);
  const items = data.questionDistributions;

  const chartData = items.map((q) => ({
    dimension: q.dimension,
    name: q.shortLabel,
    mean: q.mean,
    n: q.n,
    r1: -q.pcts[0],
    r2: -q.pcts[1],
    r3Neg: -(q.pcts[2] / 2),
    r3Pos: q.pcts[2] / 2,
    r4: q.pcts[3],
    r5: q.pcts[4],
    pcts: q.pcts,
    counts: q.counts,
  }));

  const topPositive = [...items].sort(
    (a, b) => b.pcts[3] + b.pcts[4] - (a.pcts[3] + a.pcts[4]),
  )[0];
  const topNegative = [...items].sort(
    (a, b) => b.pcts[0] + b.pcts[1] - (a.pcts[0] + a.pcts[1]),
  )[0];

  const meaning =
    items.length === 0
      ? 'Not enough responses to display individual 1–5 question distributions.'
      : `${topPositive.shortLabel} has the strongest favourable share (${(topPositive.pcts[3] + topPositive.pcts[4]).toFixed(0)}% rated 4–5), while ${topNegative.shortLabel} sees the largest unfavourable share (${(topNegative.pcts[0] + topNegative.pcts[1]).toFixed(0)}% rated 1–2).`;

  const chartHeight = Math.max(220, items.length * 32 + 40);

  return (
    <section
      aria-label="Diverging Rating Distributions"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <BarChart3 className="h-4 w-4 text-[#0072B2] dark:text-[#56B4E9]" />
            <span>1–5 Rating Distribution per Survey Question (Diverging Bars)</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Centered at Neutral (3) · Negative ratings (1–2) extend left, positive ratings (4–5) extend right
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
          {[
            { label: '1 Strongly Disagree', color: OKABE_ITO.vermilion },
            { label: '2 Disagree', color: OKABE_ITO.orange },
            { label: '3 Neutral', color: OKABE_ITO.neutralSlate },
            { label: '4 Agree', color: OKABE_ITO.skyBlue },
            { label: '5 Strongly Agree', color: OKABE_ITO.blue },
          ].map((l) => (
            <span key={l.label} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: l.color }}
              />
              <span>{l.label}</span>
            </span>
          ))}
        </div>
      </div>

      {data.isSliceSuppressed || items.length === 0 ? (
        <SuppressedCardBody minGroupSize={data.minGroupSize} />
      ) : (
        <div className="mt-4 w-full" style={{ height: chartHeight }}>
          <ResponsiveContainer width="100%" height={chartHeight}>
            <BarChart
              data={chartData}
              layout="vertical"
              stackOffset="sign"
              margin={{ top: 6, right: 20, left: 10, bottom: 4 }}
            >
              <CartesianGrid stroke={ct.gridStroke} strokeDasharray="3 3" horizontal={false} />
              <XAxis
                type="number"
                domain={[-100, 100]}
                ticks={[-100, -50, 0, 50, 100]}
                tickFormatter={(v: number) => `${Math.abs(v)}%`}
                stroke={ct.axisStroke}
                tick={{ fill: ct.tickFill, fontSize: 11 }}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={106}
                stroke={ct.axisStroke}
                tick={{ fill: ct.tickFill, fontSize: 10.5 }}
              />
              <ReferenceLine x={0} stroke={ct.axisStroke} strokeWidth={1.5} />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]?.payload as (typeof chartData)[number];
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
                        {row.name} (mean {row.mean.toFixed(2)}, n={row.n})
                      </div>
                      <div className="mt-1 space-y-0.5 font-mono text-[11px] tabular-nums">
                        <div>5★: {row.pcts[4]}% ({row.counts[4]})</div>
                        <div>4★: {row.pcts[3]}% ({row.counts[3]})</div>
                        <div>3★: {row.pcts[2]}% ({row.counts[2]})</div>
                        <div>2★: {row.pcts[1]}% ({row.counts[1]})</div>
                        <div>1★: {row.pcts[0]}% ({row.counts[0]})</div>
                      </div>
                    </div>
                  );
                }}
              />
              {/* Stack order outward from 0 on negative side */}
              <Bar dataKey="r3Neg" stackId="div" fill={OKABE_ITO.neutralSlate} isAnimationActive={false} />
              <Bar dataKey="r2" stackId="div" fill={OKABE_ITO.orange} isAnimationActive={false} />
              <Bar dataKey="r1" stackId="div" fill={OKABE_ITO.vermilion} isAnimationActive={false} />
              {/* Stack order outward from 0 on positive side */}
              <Bar dataKey="r3Pos" stackId="div" fill={OKABE_ITO.neutralSlate} isAnimationActive={false} />
              <Bar dataKey="r4" stackId="div" fill={OKABE_ITO.skyBlue} isAnimationActive={false} />
              <Bar dataKey="r5" stackId="div" fill={OKABE_ITO.blue} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      <ChartFooter
        responsesLabel={
          data.totalResponses === null
            ? 'Not enough responses'
            : `Responses: n = ${data.totalResponses}`
        }
        smallSample={data.totalResponses !== null && data.totalResponses > 0 && data.totalResponses < 5}
        meaning={meaning}
      />
    </section>
  );
};

/* 6. Priority Matrix: Driver Score vs Correlation with Engagement */
type QuadrantName = 'Act first' | 'Maintain' | 'Monitor' | 'Lower priority';

function classifyQuadrant(
  score: number,
  corr: number,
  scoreMid: number,
  corrMid: number,
): { quadrant: QuadrantName; color: string } {
  if (corr >= corrMid && score < scoreMid) {
    return { quadrant: 'Act first', color: OKABE_ITO.vermilion };
  }
  if (corr >= corrMid && score >= scoreMid) {
    return { quadrant: 'Maintain', color: OKABE_ITO.bluishGreen };
  }
  if (corr < corrMid && score < scoreMid) {
    return { quadrant: 'Monitor', color: OKABE_ITO.orange };
  }
  return { quadrant: 'Lower priority', color: OKABE_ITO.neutralSlate };
}

export const PriorityMatrixChart: React.FC<{
  data: DashboardPayload;
  isDark: boolean;
}> = ({ data, isDark }) => {
  const ct = getChartTheme(isDark);
  const drivers = data.drivers;

  const avgScore =
    drivers.length > 0
      ? drivers.reduce((s, d) => s + d.meanScore, 0) / drivers.length
      : 3.65;
  const avgCorr =
    drivers.length > 0
      ? drivers.reduce((s, d) => s + d.correlation, 0) / drivers.length
      : 0.35;

  const scoreMid = Math.round(avgScore * 100) / 100;
  const corrMid = Math.round(avgCorr * 100) / 100;

  const points = drivers.map((d: DriverCorrelation) => {
    const q = classifyQuadrant(d.meanScore, d.correlation, scoreMid, corrMid);
    return {
      ...d,
      shortLabel: SHORT_DIMENSION_LABELS[d.dimension],
      quadrant: q.quadrant,
      color: q.color,
    };
  });

  const actFirst = points.filter((p) => p.quadrant === 'Act first');
  const minX = points.length
    ? Math.max(1, Math.floor((Math.min(...points.map((p) => p.meanScore)) - 0.25) * 10) / 10)
    : 2.8;
  const maxX = points.length
    ? Math.min(5, Math.ceil((Math.max(...points.map((p) => p.meanScore)) + 0.25) * 10) / 10)
    : 4.5;
  const minY = points.length
    ? Math.min(0, Math.floor((Math.min(...points.map((p) => p.correlation)) - 0.08) * 10) / 10)
    : 0;
  const maxY = points.length
    ? Math.min(1, Math.ceil((Math.max(...points.map((p) => p.correlation)) + 0.12) * 10) / 10)
    : 0.8;

  // Greedy 2D collision-free label placement in normalized pixel space (keeps dense central clusters legible)
  const xSpan = Math.max(0.2, maxX - minX);
  const ySpan = Math.max(0.1, maxY - minY);
  const estW = 460;
  const estH = 220;
  const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  const labelPlacement = new Map<
    string,
    { dx: number; dy: number; anchor: 'start' | 'end' | 'middle' }
  >();

  // Reserve dot centers so labels try not to cover neighboring dots
  const dotCoords = points.map((p) => ({
    px: ((p.meanScore - minX) / xSpan) * estW,
    py: ((maxY - p.correlation) / ySpan) * estH,
  }));

  const candidateOffsets: Array<{ dx: number; dy: number; anchor: 'start' | 'end' | 'middle' }> = [
    { dx: 0, dy: -12, anchor: 'middle' },
    { dx: 0, dy: 16, anchor: 'middle' },
    { dx: 11, dy: 3, anchor: 'start' },
    { dx: -11, dy: 3, anchor: 'end' },
    { dx: 11, dy: -12, anchor: 'start' },
    { dx: -11, dy: -12, anchor: 'end' },
    { dx: 11, dy: 15, anchor: 'start' },
    { dx: -11, dy: 15, anchor: 'end' },
    { dx: 0, dy: -24, anchor: 'middle' },
    { dx: 0, dy: 27, anchor: 'middle' },
    { dx: 20, dy: -20, anchor: 'start' },
    { dx: -20, dy: -20, anchor: 'end' },
  ];

  points.forEach((p, idx) => {
    const { px, py } = dotCoords[idx];
    const lblW = Math.max(36, p.shortLabel.length * 5.6 + 6);
    const lblH = 13;

    let best = candidateOffsets[0];
    let bestPenalty = Infinity;

    for (const cand of candidateOffsets) {
      const cx = px + cand.dx;
      const cy = py + cand.dy;
      const x1 =
        cand.anchor === 'middle'
          ? cx - lblW / 2
          : cand.anchor === 'start'
          ? cx
          : cx - lblW;
      const x2 = x1 + lblW;
      const y1 = cy - lblH + 2;
      const y2 = cy + 3;

      let penalty = Math.hypot(cand.dx, cand.dy) * 0.15;
      if (x1 < -18 || x2 > estW + 18 || y1 < -8 || y2 > estH + 8) {
        penalty += 400;
      }
      for (const box of placedBoxes) {
        const ox = Math.max(0, Math.min(x2, box.x2) - Math.max(x1, box.x1) + 4);
        const oy = Math.max(0, Math.min(y2, box.y2) - Math.max(y1, box.y1) + 3);
        if (ox > 0 && oy > 0) penalty += ox * oy * 12;
      }
      for (let j = 0; j < dotCoords.length; j++) {
        if (j === idx) continue;
        const dc = dotCoords[j];
        if (dc.px >= x1 - 5 && dc.px <= x2 + 5 && dc.py >= y1 - 5 && dc.py <= y2 + 5) {
          penalty += 180;
        }
      }
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        best = cand;
      }
    }

    const cx = px + best.dx;
    const cy = py + best.dy;
    const x1 =
      best.anchor === 'middle'
        ? cx - lblW / 2
        : best.anchor === 'start'
        ? cx
        : cx - lblW;
    placedBoxes.push({ x1, y1: cy - lblH + 2, x2: x1 + lblW, y2: cy + 3 });
    labelPlacement.set(p.dimension, best);
  });

  const isLowCorrN = data.totalResponses !== null && data.totalResponses < 3;
  const meaning =
    points.length === 0
      ? 'Not enough responses to compute driver scores and correlations.'
      : isLowCorrN
      ? `Showing mean driver scores for n=${data.totalResponses}. Pearson correlation needs at least 3 responses to separate impact; small sample, interpret with care.`
      : actFirst.length > 0
      ? `Prioritise "${actFirst.map((p) => p.shortLabel).join(', ')}" in the Act first quadrant (high impact on engagement, below-average current score).`
      : `Top impact driver is ${points[0].shortLabel} (r=${points[0].correlation.toFixed(2)}, score ${points[0].meanScore.toFixed(2)}).`;

  return (
    <section
      aria-label="Driver Priority Matrix"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Crosshair className="h-4 w-4 text-[#D55E00]" />
            <span>Engagement Driver Priority Matrix (Score vs Pearson r)</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Quadrants split at scope averages (Score {scoreMid.toFixed(2)}, r = {corrMid.toFixed(2)})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
          {[
            { name: 'Act first', color: OKABE_ITO.vermilion },
            { name: 'Maintain', color: OKABE_ITO.bluishGreen },
            { name: 'Monitor', color: OKABE_ITO.orange },
            { name: 'Lower priority', color: OKABE_ITO.neutralSlate },
          ].map((q) => (
            <span key={q.name} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: q.color }}
              />
              <span>{q.name}</span>
            </span>
          ))}
        </div>
      </div>

      {data.isSliceSuppressed || points.length === 0 ? (
        <SuppressedCardBody minGroupSize={data.minGroupSize} />
      ) : (
        <div className="relative mt-4 h-76 w-full">
          {/* Corner Quadrant Labels */}
          <div className="pointer-events-none absolute inset-x-10 top-2 z-10 flex justify-between text-[10px] font-bold uppercase tracking-wider">
            <span className="text-[#D55E00]">Act first</span>
            <span className="text-[#009E73]">Maintain</span>
          </div>
          <div className="pointer-events-none absolute inset-x-10 bottom-9 z-10 flex justify-between text-[10px] font-bold uppercase tracking-wider">
            <span className="text-[#E69F00]">Monitor</span>
            <span className="text-slate-500 dark:text-slate-400">Lower priority</span>
          </div>

          <ResponsiveContainer width="100%" height={304}>
            <ScatterChart margin={{ top: 24, right: 28, left: -10, bottom: 12 }}>
              <CartesianGrid stroke={ct.gridStroke} strokeDasharray="3 3" />
              <XAxis
                type="number"
                dataKey="meanScore"
                name="Driver Score"
                domain={[minX, maxX]}
                stroke={ct.axisStroke}
                tick={{ fill: ct.tickFill, fontSize: 11 }}
                tickFormatter={(v: number) => v.toFixed(1)}
              />
              <YAxis
                type="number"
                dataKey="correlation"
                name="Correlation r"
                domain={[minY, maxY]}
                stroke={ct.axisStroke}
                tick={{ fill: ct.tickFill, fontSize: 11 }}
                tickFormatter={(v: number) => v.toFixed(2)}
              />
              <ZAxis range={[90, 90]} />
              <ReferenceLine x={scoreMid} stroke={ct.axisStroke} strokeDasharray="4 4" />
              <ReferenceLine y={corrMid} stroke={ct.axisStroke} strokeDasharray="4 4" />
              <Tooltip
                cursor={{ strokeDasharray: '3 3' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const p = payload[0]?.payload as (typeof points)[number];
                  return (
                    <div
                      className="rounded-lg border p-2.5 text-xs shadow-md"
                      style={{
                        backgroundColor: ct.tooltipBg,
                        borderColor: ct.tooltipBorder,
                        color: ct.tooltipText,
                      }}
                    >
                      <div className="font-bold">{p.label}</div>
                      <div className="mt-1 font-mono text-[11px] tabular-nums">
                        Score: {p.meanScore.toFixed(2)} (CI {p.ciLower.toFixed(2)}–{p.ciUpper.toFixed(2)})
                      </div>
                      <div className="font-mono text-[11px] tabular-nums">
                        Correlation r: {p.correlation.toFixed(2)} · <strong>{p.quadrant}</strong>
                      </div>
                    </div>
                  );
                }}
              />
              <Scatter data={points} isAnimationActive={false}>
                {points.map((p) => (
                  <Cell key={p.dimension} fill={p.color} />
                ))}
                <LabelList
                  dataKey="shortLabel"
                  content={(props) => {
                    const x = Number(props.x ?? 0);
                    const y = Number(props.y ?? 0);
                    const idx = Number(props.index ?? 0);
                    const point = points[idx];
                    if (!point) return null;
                    const off = labelPlacement.get(point.dimension) ?? {
                      dx: 0,
                      dy: -11,
                      anchor: 'middle' as const,
                    };
                    return (
                      <g>
                        {Math.hypot(off.dx, off.dy) > 15 && (
                          <line
                            x1={x}
                            y1={y}
                            x2={x + off.dx * 0.75}
                            y2={y + off.dy * 0.75}
                            stroke={ct.axisStroke}
                            strokeWidth={0.8}
                            strokeOpacity={0.6}
                          />
                        )}
                        <text
                          x={x + off.dx}
                          y={y + off.dy}
                          textAnchor={off.anchor}
                          fill={ct.tickFill}
                          fontSize={10}
                          fontWeight={600}
                        >
                          {point.shortLabel}
                        </text>
                      </g>
                    );
                  }}
                />
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      )}

      <ChartFooter
        responsesLabel={
          data.totalResponses === null
            ? 'Not enough responses'
            : `Responses: n = ${data.totalResponses}`
        }
        smallSample={data.totalResponses !== null && data.totalResponses > 0 && data.totalResponses < 5}
        meaning={meaning}
      />
    </section>
  );
};

/* 7. Horizontal Stacked Bars of Comment Themes by Sentiment */
export const SentimentThemesChart: React.FC<{
  data: DashboardPayload;
  hseOnly: boolean;
  isDark: boolean;
}> = ({ data, hseOnly, isDark }) => {
  const ct = getChartTheme(isDark);
  const themes = data.themes;
  const totalMentions = themes.reduce((s, t) => s + t.count, 0);
  const topTheme = themes[0];
  const mostNegative = [...themes].sort((a, b) => b.negative - a.negative)[0];

  const meaning =
    themes.length === 0
      ? 'Not enough responses: theme sentiment aggregates are suppressed or zero comments matched this filter.'
      : `${topTheme.theme} is the most discussed theme (${topTheme.count} mentions), while ${mostNegative.theme} carries the highest negative volume (${mostNegative.negative} negative comments). Raw comment text stays hidden.`;

  const height = Math.max(220, themes.length * 34 + 36);

  return (
    <section
      aria-label="Comment Themes by Sentiment"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <MessageSquareText className="h-4 w-4 text-[#009E73]" />
            <span>
              {hseOnly
                ? 'Safety & Welfare Comment Themes by Sentiment'
                : 'Comment Themes by Sentiment (Aggregate Counts Only)'}
            </span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Theme counts only · Free-text comments and excerpts are withheld for groups under 5 responses
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: OKABE_ITO.vermilion }} />
            Negative
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: OKABE_ITO.neutralSlate }} />
            Neutral
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: OKABE_ITO.bluishGreen }} />
            Positive
          </span>
        </div>
      </div>

      {data.isSliceSuppressed || themes.length === 0 ? (
        <SuppressedCardBody minGroupSize={data.minGroupSize} />
      ) : (
        <div className="mt-4 w-full" style={{ height }}>
          <ResponsiveContainer width="100%" height={height}>
            <BarChart
              data={themes}
              layout="vertical"
              margin={{ top: 6, right: 24, left: 10, bottom: 4 }}
            >
              <CartesianGrid stroke={ct.gridStroke} strokeDasharray="3 3" horizontal={false} />
              <XAxis
                type="number"
                stroke={ct.axisStroke}
                tick={{ fill: ct.tickFill, fontSize: 11 }}
              />
              <YAxis
                type="category"
                dataKey="theme"
                width={138}
                stroke={ct.axisStroke}
                tick={{ fill: ct.tickFill, fontSize: 10.5 }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: ct.tooltipBg,
                  borderColor: ct.tooltipBorder,
                  color: ct.tooltipText,
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
              />
              <Bar dataKey="negative" name="Negative" stackId="s" fill={OKABE_ITO.vermilion} isAnimationActive={false} />
              <Bar dataKey="neutral" name="Neutral" stackId="s" fill={OKABE_ITO.neutralSlate} isAnimationActive={false} />
              <Bar dataKey="positive" name="Positive" stackId="s" fill={OKABE_ITO.bluishGreen} isAnimationActive={false}>
                <LabelList
                  dataKey="count"
                  position="right"
                  style={{ fill: ct.tickFill, fontSize: 11, fontWeight: 600 }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      <ChartFooter
        responsesLabel={
          data.totalResponses === null
            ? 'Not enough responses'
            : `Responses: n = ${data.totalResponses} (${totalMentions} theme tags)`
        }
        smallSample={data.totalResponses !== null && data.totalResponses > 0 && data.totalResponses < 5}
        meaning={meaning}
      />
    </section>
  );
};

/* 9. Participation Bars with a 60% Target Line */
export const ParticipationChart: React.FC<{
  data: DashboardPayload;
  isDark: boolean;
  selectedSite: string;
  selectedDept: string;
  onDrillSite: (site: string) => void;
  onDrillDept: (dept: string) => void;
}> = ({
  data,
  isDark,
  selectedSite,
  selectedDept,
  onDrillSite,
  onDrillDept,
}) => {
  const ct = getChartTheme(isDark);
  const [groupBy, setGroupBy] = useState<'site' | 'department'>(
    data.siteMetrics.length <= 1 && data.departmentMetrics.length > 1 ? 'department' : 'site',
  );

  const rawRows = groupBy === 'site' ? data.siteMetrics : data.departmentMetrics;
  const visibleRows = rawRows.filter((r) => !r.isSuppressed && r.responseRate !== null);
  const suppressedRows = rawRows.filter((r) => r.isSuppressed);
  const totalN = visibleRows.reduce((s, r) => s + (r.responseCount ?? 0), 0);

  const chartData = visibleRows.map((r) => ({
    key: r.key,
    name:
      groupBy === 'site'
        ? (r.site ?? r.key).replace(' Head Office', ' HO')
        : r.isRollupBucket
        ? r.department ?? r.key
        : getShortDeptName(r.department ?? r.key),
    isRollupBucket: Boolean(r.isRollupBucket),
    rate: r.responseRate ?? 0,
    n: r.responseCount ?? 0,
    headcount: r.headcount,
  }));

  const meetingTarget = chartData.filter((d) => d.rate >= 60).length;
  const meaning =
    chartData.length === 0
      ? 'Not enough responses to display participation coverage rates.'
      : `${meetingTarget} of ${chartData.length} published ${groupBy === 'site' ? 'sites' : 'departments'} meet or exceed the 60% target line; ${suppressedRows.length} masked group(s) read "Not enough responses".`;

  return (
    <section
      aria-label="Participation Coverage Bars"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Users className="h-4 w-4 text-[#0072B2] dark:text-[#56B4E9]" />
            <span>Participation Coverage vs 60% Target</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Click a published bar to drill down · Suppressed groups are excluded (never plotted as 0%)
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setGroupBy('site')}
            className={`min-h-[32px] rounded-md px-2.5 text-xs font-semibold ${
              groupBy === 'site'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Sites
          </button>
          <button
            type="button"
            onClick={() => setGroupBy('department')}
            className={`min-h-[32px] rounded-md px-2.5 text-xs font-semibold ${
              groupBy === 'department'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Departments
          </button>
        </div>
      </div>

      {chartData.length === 0 ? (
        <SuppressedCardBody minGroupSize={data.minGroupSize} />
      ) : (
        <div className="mt-4 h-72 w-full">
          <ResponsiveContainer width="100%" height={288}>
            <BarChart data={chartData} margin={{ top: 22, right: 68, left: -12, bottom: 44 }}>
              <CartesianGrid stroke={ct.gridStroke} strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="name"
                interval={0}
                angle={-28}
                textAnchor="end"
                height={62}
                stroke={ct.axisStroke}
                tick={{ fill: ct.tickFill, fontSize: 10 }}
              />
              <YAxis
                domain={[0, 100]}
                stroke={ct.axisStroke}
                tick={{ fill: ct.tickFill, fontSize: 11 }}
                tickFormatter={(v: number) => `${v}%`}
              />
              <ReferenceLine
                y={60}
                stroke={OKABE_ITO.vermilion}
                strokeDasharray="5 4"
                strokeWidth={1.8}
                label={{
                  value: '60% Target',
                  position: 'right',
                  fill: OKABE_ITO.vermilion,
                  fontSize: 10.5,
                  fontWeight: 700,
                }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: ct.tooltipBg,
                  borderColor: ct.tooltipBorder,
                  color: ct.tooltipText,
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
                formatter={(val, _name, item) => {
                  const p = (item as { payload?: (typeof chartData)[number] }).payload;
                  return [`${val}% (${p?.n}/${p?.headcount})`, 'Coverage'];
                }}
              />
              <Bar
                dataKey="rate"
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
                onClick={(barData) => {
                  const row = barData as { key?: string; isRollupBucket?: boolean };
                  if (!row.key || row.isRollupBucket) return;
                  if (groupBy === 'site') {
                    onDrillSite(selectedSite === row.key ? 'All' : row.key);
                  } else {
                    onDrillDept(selectedDept === row.key ? 'All' : row.key);
                  }
                }}
                className="cursor-pointer"
              >
                {chartData.map((entry) => (
                  <Cell
                    key={entry.key}
                    fill={entry.rate >= 60 ? OKABE_ITO.bluishGreen : OKABE_ITO.blue}
                  />
                ))}
                <LabelList
                  dataKey="rate"
                  position="top"
                  formatter={(v: unknown) => `${v}%`}
                  style={{ fill: ct.tickFill, fontSize: 10 }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {suppressedRows.length > 0 && (
        <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
          <strong>Not enough responses ({suppressedRows.length}):</strong>{' '}
          {suppressedRows
            .map((r) => (groupBy === 'site' ? r.site : getShortDeptName(r.department ?? r.key)))
            .join(', ')}
        </div>
      )}

      <ChartFooter
        responsesLabel={
          chartData.length === 0
            ? 'Not enough responses'
            : `Responses: n = ${totalN} across ${chartData.length} published ${groupBy === 'site' ? 'sites' : 'departments'}`
        }
        smallSample={chartData.some((d) => d.n > 0 && d.n < 5)}
        meaning={meaning}
      />
    </section>
  );
};

/* 10. Before-and-After Dumbbell Chart for HR Initiatives */
export const InitiativeDumbbellChart: React.FC<{
  data: DashboardPayload;
}> = ({ data }) => {
  const items = data.initiatives;
  const published = items.filter((i) => !i.isSuppressed && i.before && i.after);
  const ready = data.hasEligibleBeforeAfter && published.length > 0;
  const significantLifts = published.filter((i) => i.significant && (i.delta ?? 0) > 0);
  const totalInitN = published.reduce(
    (s, i) => s + (i.before?.n ?? 0) + (i.after?.n ?? 0),
    0,
  );

  const meaning = !ready
    ? `Not enough responses yet: before/after comparisons appear once at least 2 eligible periods meet k=${data.minGroupSize} before and after launch dates.`
    : significantLifts.length > 0
    ? `${significantLifts.length} initiative(s) show statistically significant lifts (Welch p < 0.05), led by "${significantLifts[0].initiative.title}".`
    : `Tracking ${published.length} measurable initiative(s) before vs after launch dates.`;

  const toPct = (val: number) => Math.max(0, Math.min(100, ((val - 1) / 4) * 100));

  return (
    <section
      aria-label="HR Initiatives Before and After Dumbbell Chart"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Target className="h-4 w-4 text-[#009E73]" />
            <span>Before & After Impact of HR Initiatives (Dumbbell Chart · 1–5 Scale)</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Grey dot = Before launch · Coloured dot = After launch · Shown only with &ge; 2 eligible periods
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-500" />
            Before
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: OKABE_ITO.bluishGreen }} />
            After (Lift)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: OKABE_ITO.vermilion }} />
            After (Drop)
          </span>
        </div>
      </div>

      {!ready ? (
        <div className="mt-4 flex h-40 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 text-center text-xs font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-400">
          <span>Not enough responses yet</span>
          <span className="mt-1 font-normal text-[11px]">
            {items.length === 0
              ? 'No HR initiative dates configured yet, or fewer than 2 eligible periods.'
              : `Before/after charts unlock when ${items.length} initiative(s) span at least 2 eligible periods (k>=${data.minGroupSize}).`}
          </span>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {items.map((item) => {
            const isPositive = (item.delta ?? 0) >= 0;
            const afterColor = isPositive ? OKABE_ITO.bluishGreen : OKABE_ITO.vermilion;
            return (
              <div
                key={item.initiative.id}
                className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {item.initiative.title}
                    </span>
                    <span className="ml-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      ({SHORT_DIMENSION_LABELS[item.initiative.targetDimension]} ·{' '}
                      {item.initiative.site} · {item.initiative.launchDate})
                    </span>
                  </div>
                  {item.isSuppressed || !item.before || !item.after ? (
                    <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Not enough responses yet
                    </span>
                  ) : (
                    <span
                      className={`font-mono text-[11px] font-bold tabular-nums ${
                        isPositive ? 'text-[#009E73]' : 'text-[#D55E00]'
                      }`}
                    >
                      {item.before.mean.toFixed(2)} → {item.after.mean.toFixed(2)} (
                      {isPositive ? '+' : ''}
                      {item.delta?.toFixed(2)}, p={item.pValue?.toFixed(4)})
                    </span>
                  )}
                </div>

                {!item.isSuppressed && item.before && item.after && (
                  <div className="mt-2.5">
                    <div className="relative h-6 w-full">
                      {/* Scale track 1..5 */}
                      <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded bg-slate-200 dark:bg-slate-800" />
                      {/* Connector line */}
                      {(() => {
                        const leftPct = toPct(Math.min(item.before.mean, item.after.mean));
                        const rightPct = toPct(Math.max(item.before.mean, item.after.mean));
                        return (
                          <div
                            className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded"
                            style={{
                              left: `${leftPct}%`,
                              width: `${Math.max(1, rightPct - leftPct)}%`,
                              backgroundColor: afterColor,
                            }}
                          />
                        );
                      })()}
                      {/* Before dot */}
                      <div
                        title={`Before: ${item.before.mean.toFixed(2)} (n=${item.before.n})`}
                        className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-slate-500 dark:border-slate-900"
                        style={{ left: `${toPct(item.before.mean)}%` }}
                      />
                      {/* After dot */}
                      <div
                        title={`After: ${item.after.mean.toFixed(2)} (n=${item.after.n})`}
                        className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white dark:border-slate-900"
                        style={{
                          left: `${toPct(item.after.mean)}%`,
                          backgroundColor: afterColor,
                        }}
                      />
                    </div>
                    <div className="flex justify-between font-mono text-[10px] text-slate-400 dark:text-slate-500">
                      <span>1.0</span>
                      <span>2.0</span>
                      <span>3.0</span>
                      <span>4.0</span>
                      <span>5.0</span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ChartFooter
        responsesLabel={
          !ready
            ? 'Not enough responses yet'
            : `Responses: n = ${totalInitN} combined before/after ratings across ${published.length} initiative(s)`
        }
        smallSample={ready && published.some((i) => (i.before?.n ?? 0) < 5 || (i.after?.n ?? 0) < 5)}
        meaning={meaning}
      />
    </section>
  );
};

/* 11. Action Status Bar and Alert List */
export const ActionsAndAlertsSection: React.FC<{
  data: DashboardPayload;
  showAlertList: boolean;
  isDark: boolean;
  onDrillGroup: (params: { site?: string; department?: string; region?: string }) => void;
}> = ({ data, showAlertList, isDark, onDrillGroup }) => {
  const ct = getChartTheme(isDark);
  const act = data.actionStatusSummary;
  const barRow = [
    {
      name: 'Actions',
      Completed: act.completed,
      'In Progress': act.inProgress,
      Open: act.open,
      Deferred: act.deferred,
    },
  ];

  const openAlerts = data.scopedAlerts.filter((a) => !a.acknowledged);
  const meaning =
    act.total === 0
      ? 'No HR/site actions are currently logged inside this filter slice.'
      : `${act.completed} of ${act.total} scoped action(s) completed, with ${act.overdue} overdue${
          showAlertList ? ` and ${openAlerts.length} unacknowledged shift alert(s) requiring review` : ''
        }.`;

  return (
    <section
      aria-label="Action Status and Shift Alerts"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <CheckCircle2 className="h-4 w-4 text-[#009E73]" />
            <span>Action Status & Statistical Shift Alerts</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Execution progress for scoped interventions and Welch t-test shifts (|Δ| &ge; 0.30, p &lt; 0.05)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: OKABE_ITO.bluishGreen }} />
            Completed ({act.completed})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: OKABE_ITO.blue }} />
            In Progress ({act.inProgress})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: OKABE_ITO.orange }} />
            Open ({act.open})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: OKABE_ITO.neutralSlate }} />
            Deferred ({act.deferred})
          </span>
        </div>
      </div>

      {/* Action Status Stacked Bar */}
      <div className="mt-3 h-20 w-full">
        {act.total === 0 ? (
          <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-400">
            No actions logged for the current filter
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={80}>
            <BarChart data={barRow} layout="vertical" margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
              <XAxis type="number" hide domain={[0, Math.max(1, act.total)]} />
              <YAxis type="category" dataKey="name" hide />
              <Tooltip
                contentStyle={{
                  backgroundColor: ct.tooltipBg,
                  borderColor: ct.tooltipBorder,
                  color: ct.tooltipText,
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
              />
              <Bar dataKey="Completed" stackId="a" fill={OKABE_ITO.bluishGreen} isAnimationActive={false} />
              <Bar dataKey="In Progress" stackId="a" fill={OKABE_ITO.blue} isAnimationActive={false} />
              <Bar dataKey="Open" stackId="a" fill={OKABE_ITO.orange} isAnimationActive={false} />
              <Bar dataKey="Deferred" stackId="a" fill={OKABE_ITO.neutralSlate} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Scoped Alert List */}
      <div className="mt-4">
        <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-[#D55E00]" />
            <span>Material Shift Alerts in Scope</span>
          </span>
          {showAlertList && (
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {openAlerts.length} open / {data.scopedAlerts.length} total
            </span>
          )}
        </div>

        {!showAlertList ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
            Detailed Welch t-test shift alerts are restricted to HR Analyst, HR Site Partner, HSE Head, and Super Admin roles under the Access Matrix.
          </div>
        ) : data.scopedAlerts.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
            No statistically significant shifts (&ge; 0.30 pts, p &lt; 0.05) detected in this filter slice above k={data.minGroupSize}.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {data.scopedAlerts.slice(0, 6).map((al) => (
              <div
                key={al.id}
                className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900 dark:text-white">
                    <span
                      className={`font-mono text-[11px] uppercase ${
                        al.severity === 'critical' ? 'text-[#D55E00]' : 'text-[#E69F00]'
                      }`}
                    >
                      [{al.severity}]
                    </span>
                    <span className="truncate">
                      {al.groupName} — {al.dimensionLabel}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {al.baselinePeriod}: {al.baselineCI.mean.toFixed(2)} → {al.currentPeriod}:{' '}
                    {al.currentCI.mean.toFixed(2)} (Δ {al.delta >= 0 ? '+' : ''}
                    {al.delta.toFixed(2)}, p={al.pValue.toFixed(4)}, n={al.currentCI.n})
                    {al.acknowledged ? ' · Acknowledged' : ''}
                  </div>
                </div>

                {(al.site || al.department || al.region) && (
                  <button
                    type="button"
                    onClick={() =>
                      onDrillGroup({
                        site: al.site,
                        department: al.department,
                        region: al.region,
                      })
                    }
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    Drill Down
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <ChartFooter
        responsesLabel={
          data.totalResponses === null
            ? 'Not enough responses yet'
            : `Responses: n = ${data.totalResponses} · Scoped actions: ${act.total} (${act.overdue} overdue)`
        }
        smallSample={data.totalResponses !== null && data.totalResponses > 0 && data.totalResponses < 5}
        meaning={meaning}
      />
    </section>
  );
};
