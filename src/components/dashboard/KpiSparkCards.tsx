import React from 'react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import type { DashboardPayload } from '../../shared/types';
import { OKABE_ITO, getChartTheme } from './chartTheme';

interface Props {
  data: DashboardPayload;
  isDark: boolean;
  hseOnly: boolean;
}

interface SparkDatum {
  month: string;
  value: number | null;
}

const Sparkline: React.FC<{
  series: Array<number | null>;
  months: string[];
  color: string;
  isDark: boolean;
  unit?: string;
}> = ({ series, months, color, isDark, unit = '' }) => {
  const ct = getChartTheme(isDark);
  const chartData: SparkDatum[] = months.map((m, idx) => ({
    month: m,
    value: series[idx] ?? null,
  }));
  const validPoints = chartData.filter((d) => d.value !== null).length;
  if (validPoints < 2) {
    return (
      <div className="mt-2 flex h-11 items-center text-[11px] font-mono text-slate-400 dark:text-slate-500">
        {validPoints === 1 ? '1 cycle recorded' : 'No trend cycles yet'}
      </div>
    );
  }

  return (
    <div className="mt-2 h-11 w-full">
      <ResponsiveContainer width="100%" height={44}>
        <AreaChart data={chartData} margin={{ top: 4, right: 2, left: 2, bottom: 2 }}>
          <Tooltip
            contentStyle={{
              backgroundColor: ct.tooltipBg,
              borderColor: ct.tooltipBorder,
              color: ct.tooltipText,
              fontSize: '11px',
              padding: '4px 8px',
              borderRadius: '6px',
            }}
            formatter={(val) =>
              val == null ? ['Not enough responses yet', ''] : [`${val}${unit}`, '']
            }
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={2}
            fill={color}
            fillOpacity={isDark ? 0.24 : 0.16}
            connectNulls={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};

export const KpiSparkCards: React.FC<Props> = ({ data, isDark, hseOnly }) => {
  const safetyCi = data.dimensions?.safety ?? null;
  const engScore = hseOnly ? safetyCi : data.overallEngagement;
  const engTitle = hseOnly ? 'Safety Mean Score' : 'Overall Engagement';
  const suppressedSlice = data.isSliceSuppressed || engScore === null;
  const isSmallSlice =
    !suppressedSlice && data.totalResponses !== null && data.totalResponses > 0 && data.totalResponses < 5;

  return (
    <section aria-label="Key Performance Indicators" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {/* 1. Engagement (or Safety Score for HSE Head) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          {engTitle}
        </div>
        <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
          {suppressedSlice ? (
            <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
              Not enough responses
            </span>
          ) : (
            `${engScore.mean.toFixed(2)} / 5`
          )}
        </div>
        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
          {suppressedSlice
            ? `Below k=${data.minGroupSize} or masked`
            : `n=${data.totalResponses ?? engScore.n} · 95% CI: ${engScore.lower.toFixed(2)}–${engScore.upper.toFixed(2)}`}
        </div>
        {isSmallSlice && (
          <div className="mt-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
            Small sample, interpret with care
          </div>
        )}
        <Sparkline
          series={
            hseOnly
              ? data.trends.map((t) => (t.isSuppressed ? null : t.safety?.mean ?? null))
              : data.sparklines.engagement
          }
          months={data.sparklines.months}
          color={hseOnly ? OKABE_ITO.bluishGreen : OKABE_ITO.blue}
          isDark={isDark}
        />
      </div>

      {/* 2. Participation */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Participation Coverage
        </div>
        <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
          {data.overallParticipationPct === null ? (
            <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
              Not enough responses
            </span>
          ) : (
            `${data.overallParticipationPct}%`
          )}
        </div>
        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
          {data.totalResponses === null
            ? 'Suppressed slice'
            : `${data.totalResponses} / ${data.eligibleHeadcount} in scope`}
        </div>
        {isSmallSlice && (
          <div className="mt-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
            Small sample, interpret with care
          </div>
        )}
        <Sparkline
          series={data.sparklines.participationPct}
          months={data.sparklines.months}
          color={OKABE_ITO.skyBlue}
          isDark={isDark}
          unit="%"
        />
      </div>

      {/* 3. Positive Sentiment */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Positive Sentiment
        </div>
        <div className="mt-1.5 text-2xl font-bold tabular-nums text-[#009E73]">
          {data.positiveSentimentPct === null || !data.sentimentBreakdown ? (
            <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
              Not enough responses
            </span>
          ) : (
            `${data.positiveSentimentPct}%`
          )}
        </div>
        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
          {data.sentimentBreakdown
            ? `${data.sentimentBreakdown.positive} of ${data.sentimentBreakdown.totalLabeled} labeled`
            : `Masked below k=${data.minGroupSize}`}
        </div>
        {isSmallSlice && (
          <div className="mt-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
            Small sample, interpret with care
          </div>
        )}
        <Sparkline
          series={data.sparklines.positivePct}
          months={data.sparklines.months}
          color={OKABE_ITO.bluishGreen}
          isDark={isDark}
          unit="%"
        />
      </div>

      {/* 4. Open Alerts */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Open Alerts
        </div>
        <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
          {data.alertsRestricted ? (
            <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
              HR / HSE Only
            </span>
          ) : data.isSliceSuppressed || data.openAlertsCount === null ? (
            <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
              Not enough responses
            </span>
          ) : (
            <span className={data.openAlertsCount > 0 ? 'text-[#D55E00]' : ''}>
              {data.openAlertsCount}
            </span>
          )}
        </div>
        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
          {data.alertsRestricted
            ? 'Restricted by Access Matrix'
            : data.isSliceSuppressed || data.openAlertsCount === null
            ? `Masked below k=${data.minGroupSize}`
            : `${data.scopedAlerts.filter((a) => !a.acknowledged && a.severity === 'critical').length} critical shifts (Welch p<0.05)`}
        </div>
        {data.alertsRestricted ? (
          <div className="mt-2 flex h-11 items-center text-[11px] text-slate-400 dark:text-slate-500">
            Role policy active
          </div>
        ) : (
          <Sparkline
            series={data.sparklines.openAlerts}
            months={data.sparklines.months}
            color={OKABE_ITO.vermilion}
            isDark={isDark}
          />
        )}
      </div>

      {/* 5. Actions Overdue */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Actions Overdue
        </div>
        <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
          <span className={data.overdueActionsCount > 0 ? 'text-[#E69F00]' : 'text-[#009E73]'}>
            {data.overdueActionsCount}
          </span>
        </div>
        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
          {data.actionStatusSummary.open + data.actionStatusSummary.inProgress} active of{' '}
          {data.actionStatusSummary.total} scoped
        </div>
        <Sparkline
          series={data.sparklines.overdueActions}
          months={data.sparklines.months}
          color={OKABE_ITO.orange}
          isDark={isDark}
        />
      </div>
    </section>
  );
};
