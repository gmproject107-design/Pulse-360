import React, { useCallback, useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import { Info, Lock, Sparkles } from 'lucide-react';
import type { PublicOrgPayload } from '../lib/api';
import {
  buildDashboardCsvUrl,
  downloadProtectedFile,
  fetchDashboard,
  generateAiExecutiveSummary,
  logReportExportAudit,
} from '../lib/api';
import type {
  DashboardPayload,
  DashboardPeriod,
  Region,
  UserSessionProfile,
} from '../shared/types';
import { getDashboardRoleView } from './dashboard/chartTheme';
import {
  DashboardFilters,
  type DashboardFilterState,
} from './dashboard/DashboardFilters';
import {
  ActionsAndAlertsSection,
  DivergingRatingsChart,
  InitiativeDumbbellChart,
  ParticipationChart,
  PriorityMatrixChart,
  SentimentThemesChart,
} from './dashboard/DiagnosticCharts';
import { IndiaSiteMap } from './dashboard/IndiaSiteMap';
import { KpiSparkCards } from './dashboard/KpiSparkCards';
import {
  DriverHeatmap,
  EngagementTrendChart,
} from './dashboard/TrendAndHeatmapCharts';

interface Props {
  org: PublicOrgPayload;
  profile: UserSessionProfile;
  minGroupSize: number;
  onChangeMinGroupSize: (k: number) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const DEFAULT_FILTERS: DashboardFilterState = {
  period: 'All',
  region: 'All',
  site: 'All',
  department: 'All',
  projectId: 'All',
  cadence: 'All',
};

export const DashboardScreen: React.FC<Props> = ({
  org,
  profile,
  minGroupSize,
  onChangeMinGroupSize,
  theme,
  onToggleTheme: _onToggleTheme,
}) => {
  const [filters, setFilters] = useState<DashboardFilterState>(DEFAULT_FILTERS);
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const isDark = theme === 'dark';
  const roleView = getDashboardRoleView(profile.accessLevel);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchDashboard({
      period: filters.period,
      region: filters.region,
      site: filters.site,
      department: filters.department,
      projectId: filters.projectId,
      cadence: filters.cadence,
      minGroupSize,
    })
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters, minGroupSize]);

  const handleDrillSite = useCallback(
    (siteName: string) => {
      if (siteName === 'All') {
        setFilters((prev) => ({ ...prev, site: 'All', projectId: 'All' }));
        return;
      }
      const target = data?.siteMetrics.find((s) => (s.site ?? s.key) === siteName);
      if (!target || target.isSuppressed) return;
      if (
        data &&
        !data.availableFilters.sites.some((s) => s.name === siteName)
      ) {
        return;
      }
      setFilters((prev) => ({
        ...prev,
        site: siteName,
        region: target.region ?? prev.region,
        projectId: 'All',
      }));
    },
    [data],
  );

  const handleDrillDept = useCallback(
    (deptName: string) => {
      if (deptName === 'All') {
        setFilters((prev) => ({ ...prev, department: 'All' }));
        return;
      }
      const target = data?.departmentMetrics.find(
        (d) => (d.department ?? d.key) === deptName,
      );
      if (!target || target.isSuppressed) return;
      if (
        data &&
        !data.availableFilters.departments.some((d) => d.name === deptName)
      ) {
        return;
      }
      setFilters((prev) => ({ ...prev, department: deptName }));
    },
    [data],
  );

  const handleDrillPeriod = useCallback(
    (period: DashboardPeriod) => {
      if (period !== 'All') {
        const pt = data?.trends.find((t) => t.period === period);
        if (pt?.isSuppressed) return;
      }
      setFilters((prev) => ({ ...prev, period }));
    },
    [data],
  );

  const handleDrillAlertGroup = useCallback(
    (params: { site?: string; department?: string; region?: string }) => {
      setFilters((prev) => ({
        ...prev,
        site:
          params.site &&
          data?.availableFilters.sites.some((s) => s.name === params.site)
            ? params.site
            : prev.site,
        department:
          params.department &&
          data?.availableFilters.departments.some((d) => d.name === params.department)
            ? params.department
            : prev.department,
        region:
          params.region &&
          data?.availableFilters.regions.includes(params.region as Region)
            ? (params.region as Region)
            : prev.region,
      }));
    },
    [data],
  );

  const handleGenerateBriefing = async () => {
    setAiBusy(true);
    setAiError(null);
    try {
      const res = await generateAiExecutiveSummary({
        period: filters.period,
        region: filters.region,
        site: filters.site,
        department: filters.department,
        projectId: filters.projectId,
        cadence: filters.cadence,
        minGroupSize,
      });
      setData((prev) => (prev ? { ...prev, aiSummary: res.summary } : prev));
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Gemini summary error.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleExportCsv = async () => {
    if (!roleView.canExport) return;
    setExportBusy(true);
    setExportNotice(null);
    try {
      const url = buildDashboardCsvUrl({
        period: filters.period,
        region: filters.region,
        site: filters.site,
        department: filters.department,
        projectId: filters.projectId,
        cadence: filters.cadence,
        minGroupSize,
      });
      await downloadProtectedFile(url, 'pulse360_dashboard_view.csv');
      setExportNotice('Exported filtered dashboard CSV with privacy suppression intact.');
    } catch (err) {
      setExportNotice(err instanceof Error ? err.message : 'CSV export failed.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleExportPdf = () => {
    if (!data || !roleView.canExport) return;
    const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
    let y = 46;
    const lineH = 15;
    const ensureSpace = (needed = 40) => {
      if (y + needed > 790) {
        pdf.addPage();
        y = 46;
      }
    };

    pdf.setFontSize(15);
    pdf.text('Pulse360 EPC — Dashboard Analytics Export', 40, y);
    y += 20;
    pdf.setFontSize(9.5);
    pdf.text(`Scope: ${data.scopeSummary}`, 40, y);
    y += 14;
    pdf.text(
      `Filters: Period=${filters.period}, Region=${filters.region}, Site=${filters.site}, Dept=${filters.department}, Project=${filters.projectId} | Min k=${data.minGroupSize}`,
      40,
      y,
    );
    y += 22;

    pdf.setFontSize(12);
    pdf.text('KPI Summary', 40, y);
    y += 16;
    pdf.setFontSize(10);
    const engText =
      data.isSliceSuppressed || !data.overallEngagement
        ? 'Not enough responses yet'
        : `${data.overallEngagement.mean.toFixed(2)} / 5.00 (95% CI ${data.overallEngagement.lower.toFixed(2)}–${data.overallEngagement.upper.toFixed(2)})`;
    pdf.text(`Overall Engagement: ${engText}`, 40, y);
    y += lineH;
    pdf.text(
      `Participation: ${
        data.overallParticipationPct === null
          ? 'Not enough responses yet'
          : `${data.overallParticipationPct}% (${data.totalResponses}/${data.eligibleHeadcount})`
      }`,
      40,
      y,
    );
    y += lineH;
    pdf.text(
      `Positive Sentiment: ${
        data.positiveSentimentPct === null
          ? 'Not enough responses yet'
          : `${data.positiveSentimentPct}%`
      }`,
      40,
      y,
    );
    y += lineH;
    pdf.text(
      `Open Alerts: ${
        data.alertsRestricted
          ? 'Restricted (HR/HSE Only)'
          : data.openAlertsCount === null
          ? 'Not enough responses yet'
          : String(data.openAlertsCount)
      } | Overdue Actions: ${data.overdueActionsCount}`,
      40,
      y,
    );
    y += 24;

    if (data.drivers.length > 0 && !data.isSliceSuppressed) {
      ensureSpace(90);
      pdf.setFontSize(12);
      pdf.text('Driver Scores & Correlation (Priority Matrix)', 40, y);
      y += 16;
      pdf.setFontSize(9.5);
      for (const drv of data.drivers) {
        ensureSpace(20);
        pdf.text(
          `• ${drv.label}: mean ${drv.meanScore.toFixed(2)} (CI ${drv.ciLower.toFixed(2)}–${drv.ciUpper.toFixed(2)}), r = ${drv.correlation.toFixed(2)}`,
          40,
          y,
        );
        y += 14;
      }
      y += 10;
    }

    ensureSpace(90);
    pdf.setFontSize(12);
    pdf.text('Site Breakdown (Privacy & Complementary Suppression Applied)', 40, y);
    y += 16;
    pdf.setFontSize(9.5);
    for (const s of data.siteMetrics) {
      ensureSpace(18);
      if (data.isSliceSuppressed || s.isSuppressed) {
        pdf.text(
          `• ${s.site} (${s.region}): Not enough responses yet (${s.suppressionReason ?? 'below threshold'})`,
          40,
          y,
        );
      } else {
        const val = roleView.hseOnly
          ? s.dimensions?.safety.mean
          : s.overallEngagement?.mean;
        const smallNote =
          s.responseCount !== null && s.responseCount > 0 && s.responseCount < 5
            ? ' [Small sample, interpret with care]'
            : '';
        pdf.text(
          `• ${s.site} (${s.region}): n=${s.responseCount}/${s.headcount} (${s.responseRate}%), ${roleView.hseOnly ? 'Safety' : 'Engagement'}=${val?.toFixed(2)}${smallNote}`,
          40,
          y,
        );
      }
      y += 14;
    }

    if (data.departmentGroupMetrics && data.departmentGroupMetrics.length > 0) {
      ensureSpace(90);
      y += 10;
      pdf.setFontSize(12);
      pdf.text('Department Group Rollups (Privacy & Complementary Suppression Applied)', 40, y);
      y += 16;
      pdf.setFontSize(9.5);
      for (const g of data.departmentGroupMetrics) {
        ensureSpace(18);
        const label = g.groupName ?? g.key;
        if (data.isSliceSuppressed || g.isSuppressed) {
          pdf.text(
            `• ${label}: Not enough responses (${g.suppressionReason ?? 'below threshold'})`,
            40,
            y,
          );
        } else {
          const val = roleView.hseOnly
            ? g.dimensions?.safety.mean
            : g.overallEngagement?.mean;
          pdf.text(
            `• ${label}: n=${g.responseCount}/${g.headcount} (${g.responseRate}%), ${roleView.hseOnly ? 'Safety' : 'Engagement'}=${val?.toFixed(2) ?? '—'}`,
            40,
            y,
          );
        }
        y += 14;
      }
    }

    pdf.save(`pulse360_dashboard_${filters.period}_${Date.now()}.pdf`);
    void logReportExportAudit('DASHBOARD_PDF').catch(() => {});
    setExportNotice('Exported permitted dashboard view as PDF and logged in audit trail.');
  };

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
        Computing privacy-checked aggregates, 95% confidence intervals, and Welch t-test signals...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
        {error}
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="min-w-0 space-y-5">
      {/* 1. Filters (Bottom sheet on mobile, scoped to user's access) */}
      <DashboardFilters
        filters={filters}
        available={data.availableFilters}
        minGroupSize={minGroupSize}
        minGroupSizeFloor={org.minGroupSizeFloor}
        scopeSummary={data.scopeSummary}
        canExport={roleView.canExport}
        onChangeFilters={setFilters}
        onChangeMinGroupSize={onChangeMinGroupSize}
        onReset={() => setFilters(DEFAULT_FILTERS)}
        onExportCsv={handleExportCsv}
        onExportPdf={handleExportPdf}
        exportBusy={exportBusy}
      />

      {exportNotice && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
          {exportNotice}
        </div>
      )}

      {/* Privacy & Complementary Suppression Banner when current slice is masked */}
      {data.isSliceSuppressed && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-bold">Not enough responses yet in this filter slice</div>
            <p className="mt-0.5">
              {data.sliceSuppressionReason === 'complementary'
                ? `This group meets k=${data.minGroupSize} on its own, but is masked under complementary suppression so a smaller masked group cannot be reconstructed by subtraction.`
                : `This slice contains fewer than k=${data.minGroupSize} responses. Reset filters or widen your period/scope to view published aggregates.`}
            </p>
          </div>
        </div>
      )}

      {!data.isSliceSuppressed && data.totalResponses !== null && data.totalResponses > 0 && data.totalResponses < 5 && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>Small sample, interpret with care</strong> (n = {data.totalResponses}). Aggregate averages and theme counts are shown with no names, User IDs, emails, device details, IP addresses, or exact submission times. Free-text comments stay hidden until a group reaches 5 responses.
          </div>
        </div>
      )}

      {/* 2. Score cards with sparklines */}
      {roleView.scoreCards && (
        <KpiSparkCards data={data} isDark={isDark} hseOnly={roleView.hseOnly} />
      )}

      {/* AI Aggregate Briefing Strip */}
      {roleView.aiBriefing && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Sparkles className="h-4 w-4 text-[#0072B2] dark:text-[#56B4E9]" />
                <span>Aggregate-Only Executive Briefing</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Drafted solely from published k={data.minGroupSize} aggregates · Zero raw comments sent to Gemini
              </p>
            </div>
            <button
              type="button"
              onClick={handleGenerateBriefing}
              disabled={aiBusy || data.isSliceSuppressed}
              className="min-h-[40px] rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              {aiBusy ? 'Drafting Briefing...' : 'Generate AI Briefing'}
            </button>
          </div>
          {aiError && (
            <p className="mt-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
              {aiError}
            </p>
          )}
          {data.aiSummary && !data.isSliceSuppressed && (
            <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
              {data.aiSummary}
            </p>
          )}
        </section>
      )}

      {/* 3. Engagement trend line with 95% confidence band and HR initiative markers */}
      {roleView.trend && (
        <EngagementTrendChart
          data={data}
          hseOnly={roleView.hseOnly}
          isDark={isDark}
          selectedPeriod={filters.period}
          onDrillPeriod={handleDrillPeriod}
        />
      )}

      {/* 4. Heatmap of sites or departments against drivers (scrolls sideways on mobile) */}
      {roleView.heatmap && (
        <DriverHeatmap
          data={data}
          isDark={isDark}
          selectedSite={filters.site}
          selectedDept={filters.department}
          onDrillSite={handleDrillSite}
          onDrillDept={handleDrillDept}
        />
      )}

      {/* 5. Diverging stacked bars of 1-5 ratings per question */}
      {roleView.divergingBars && (
        <DivergingRatingsChart data={data} isDark={isDark} />
      )}

      {/* 6. Priority matrix (Score vs Correlation with 4 quadrants) */}
      {roleView.priorityMatrix && (
        <PriorityMatrixChart data={data} isDark={isDark} />
      )}

      {/* 7. Horizontal stacked bars of comment themes by sentiment */}
      {roleView.themesChart && (
        <SentimentThemesChart
          data={data}
          hseOnly={roleView.hseOnly}
          isDark={isDark}
        />
      )}

      {/* 8. India map of site scores, with a list view alternative */}
      {roleView.indiaMap && (
        <IndiaSiteMap
          data={data}
          hseOnly={roleView.hseOnly}
          isDark={isDark}
          selectedSite={filters.site}
          onDrillSite={handleDrillSite}
        />
      )}

      {/* 9. Participation bars with a 60% target line */}
      {roleView.participationBars && (
        <ParticipationChart
          data={data}
          isDark={isDark}
          selectedSite={filters.site}
          selectedDept={filters.department}
          onDrillSite={handleDrillSite}
          onDrillDept={handleDrillDept}
        />
      )}

      {/* 10. Before-and-after dumbbell chart for HR initiatives */}
      {roleView.initiativeDumbbell && <InitiativeDumbbellChart data={data} />}

      {/* 11. Action status bar and alert list */}
      {roleView.actionsAndAlerts && (
        <ActionsAndAlertsSection
          data={data}
          showAlertList={roleView.showAlertList}
          isDark={isDark}
          onDrillGroup={handleDrillAlertGroup}
        />
      )}

      {/* Department Groups Rollup Table (Privacy-preserving k-anonymity groups) */}
      {(roleView.heatmap || roleView.participationBars) &&
        data.departmentGroupMetrics &&
        data.departmentGroupMetrics.length > 0 && (
          <section
            aria-label="Department Group Rollups"
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Department Group Rollups (k &ge; {data.minGroupSize})
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Departments below k={data.minGroupSize} are combined under their group heading with subtraction-proof complementary suppression.
                </p>
              </div>
            </div>
            <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Department Group</th>
                    <th className="px-3 py-2">Responses / HC</th>
                    <th className="px-3 py-2">{roleView.hseOnly ? 'Safety Mean' : 'Engagement Mean'}</th>
                    <th className="px-3 py-2">Privacy State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.departmentGroupMetrics.map((g) => {
                    const metric = roleView.hseOnly
                      ? g.dimensions?.safety
                      : g.overallEngagement;
                    return (
                      <tr key={g.key}>
                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">
                          {g.groupName ?? g.key}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-700 dark:text-slate-300">
                          {g.isSuppressed || data.isSliceSuppressed
                            ? 'Not enough responses'
                            : `${g.responseCount}/${g.headcount} (${g.responseRate}%)`}
                        </td>
                        <td className="px-3 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {g.isSuppressed || data.isSliceSuppressed || !metric
                            ? 'Not enough responses'
                            : `${metric.mean.toFixed(2)} / 5.00`}
                        </td>
                        <td className="px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {g.isSuppressed
                            ? g.suppressionReason === 'complementary'
                              ? 'Complementary suppression'
                              : `Below k=${data.minGroupSize}`
                            : g.responseCount !== null && g.responseCount > 0 && g.responseCount < 5
                            ? <span className="font-semibold text-amber-700 dark:text-amber-300">Small sample, interpret with care</span>
                            : 'Published'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

      {/* Rollup governance footer note */}
      {data.rolledUpSummaries.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#E69F00]" />
          <div>
            <strong>Privacy Rollup Summary (k={data.minGroupSize}):</strong>{' '}
            {data.rolledUpSummaries
              .slice(0, 6)
              .map((r) => `${r.originalGroup} → ${r.rolledUpTo}`)
              .join(' · ')}
            {data.rolledUpSummaries.length > 6
              ? ` (+${data.rolledUpSummaries.length - 6} more)`
              : ''}
          </div>
        </div>
      )}
    </div>
  );
};
