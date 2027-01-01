import React, { useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import { FileCode2, FileSpreadsheet, FileText } from 'lucide-react';
import { downloadProtectedFile, fetchMonthlyReport, logReportExportAudit } from '../lib/api';
import type { MonthlyReportPayload } from '../shared/types';

interface Props {
  minGroupSize: number;
}

export const ReportsScreen: React.FC<Props> = ({ minGroupSize }) => {
  const [report, setReport] = useState<MonthlyReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    fetchMonthlyReport(minGroupSize)
      .then(setReport)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load report.'))
      .finally(() => setLoading(false));
  }, [minGroupSize]);

  const handleExportPdf = () => {
    if (!report) return;
    const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
    let y = 48;
    pdf.setFontSize(16);
    pdf.text(`Pulse360 EPC Monthly Report — ${report.reportMonth}`, 40, y);
    y += 20;
    pdf.setFontSize(10);
    pdf.text(`Scope: ${report.scopeSummary} | Threshold k >= ${report.minGroupSize}`, 40, y);
    y += 18;
    const respText =
      report.totalResponses === null
        ? 'Not enough responses yet'
        : `${report.totalResponses} (${report.participationPct ?? '—'}% coverage)`;
    const meanText =
      report.overallMean === null ? 'Not enough responses yet' : `${report.overallMean.toFixed(2)} / 5.00`;
    const smallFlag =
      report.totalResponses !== null && report.totalResponses > 0 && report.totalResponses < 5
        ? ' [Small sample, interpret with care]'
        : '';
    pdf.text(`Responses: ${respText}${smallFlag} | Mean: ${meanText}`, 40, y);
    y += 26;

    pdf.setFontSize(12);
    pdf.text('Executive Summary', 40, y);
    y += 16;
    pdf.setFontSize(10);
    const sumLines = pdf.splitTextToSize(report.executiveSummary, 515) as string[];
    pdf.text(sumLines, 40, y);
    y += sumLines.length * 14 + 14;

    pdf.setFontSize(12);
    pdf.text('Key Findings', 40, y);
    y += 16;
    pdf.setFontSize(10);
    for (const f of report.keyFindings) {
      const lines = pdf.splitTextToSize(`• ${f}`, 515) as string[];
      pdf.text(lines, 40, y);
      y += lines.length * 14 + 4;
    }

    y += 10;
    pdf.setFontSize(12);
    pdf.text('Methodological & Privacy Limitations', 40, y);
    y += 16;
    pdf.setFontSize(10);
    for (const l of report.limitations) {
      const lines = pdf.splitTextToSize(`• ${l}`, 515) as string[];
      pdf.text(lines, 40, y);
      y += lines.length * 14 + 4;
    }

    if (report.departmentGroupTable && report.departmentGroupTable.length > 0) {
      y += 14;
      if (y > 720) {
        pdf.addPage();
        y = 48;
      }
      pdf.setFontSize(12);
      pdf.text('Department Group Rollups (k-Anonymity Enforced)', 40, y);
      y += 16;
      pdf.setFontSize(9.5);
      for (const g of report.departmentGroupTable) {
        if (y > 770) {
          pdf.addPage();
          y = 48;
        }
        const label = g.groupName ?? g.key;
        const val = g.isSuppressed
          ? `Not enough responses (${g.suppressionReason ?? 'suppressed'})`
          : `n=${g.responseCount}/${g.headcount} (${g.responseRate}%), Mean=${g.overallEngagement?.mean.toFixed(2) ?? '—'}`;
        pdf.text(`• ${label}: ${val}`, 40, y);
        y += 14;
      }
    }

    pdf.save(`pulse360_epc_report_${report.reportMonth.replace(/\s+/g, '_')}.pdf`);
    void logReportExportAudit('PDF').catch(() => {});
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Compiling monthly executive report...
      </div>
    );
  }
  if (error || !report) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        {error || 'Report unavailable.'}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Monthly Governance & Sentiment Report — {report.reportMonth}
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            {report.scopeSummary} · Minimum group size k={report.minGroupSize} · Free-text comments withheld below 5 responses
          </p>
          {report.totalResponses !== null && report.totalResponses > 0 && report.totalResponses < 5 && (
            <p className="mt-1.5 inline-block rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
              Small sample, interpret with care (n = {report.totalResponses})
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <FileText className="h-4 w-4" />
            Export PDF
          </button>
          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                `/api/exports/csv?minGroupSize=${minGroupSize}`,
                'pulse360_epc_anonymised_aggregates.csv',
              )
            }
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-teal-700" />
            Anonymised CSV
          </button>
          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                `/api/exports/python?minGroupSize=${minGroupSize}`,
                'pulse360_analysis.py',
              )
            }
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <FileCode2 className="h-4 w-4 text-slate-700" />
            Python / Pandas Script
          </button>
        </div>
      </div>

      <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Executive Summary</h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
            {report.executiveSummary}
          </p>
        </div>

        <div>
          <h3 className="text-sm font-bold text-slate-900">Key Findings</h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs text-slate-700">
            {report.keyFindings.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-bold text-slate-900">Ranked Action Priorities</h3>
          <div className="mt-2 space-y-2">
            {report.rankedPriorities.map((p) => (
              <div
                key={p.rank}
                className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs"
              >
                <div>
                  <span className="font-mono font-bold text-slate-900">#{p.rank} </span>
                  <span className="font-semibold text-slate-900">{p.area}</span>
                  <p className="mt-0.5 text-slate-600">
                    {p.recommendedAction} ({p.evidence})
                  </p>
                </div>
                <span className="font-mono text-[11px] font-bold text-amber-800">
                  {p.urgency}
                </span>
              </div>
            ))}
          </div>
        </div>

        {report.departmentGroupTable && report.departmentGroupTable.length > 0 && (
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Department Group Rollups (k &ge; {report.minGroupSize})
            </h3>
            <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Department Group</th>
                    <th className="px-3 py-2">Responses / HC</th>
                    <th className="px-3 py-2">Engagement Mean</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.departmentGroupTable.map((g) => (
                    <tr key={g.key}>
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        {g.groupName ?? g.key}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-700">
                        {g.isSuppressed
                          ? 'Not enough responses'
                          : `${g.responseCount}/${g.headcount} (${g.responseRate}%)`}
                        {!g.isSuppressed && g.responseCount !== null && g.responseCount > 0 && g.responseCount < 5 && (
                          <div className="font-sans text-[10px] font-semibold text-amber-700">
                            Small sample, interpret with care
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-700">
                        {g.isSuppressed || !g.overallEngagement
                          ? `Not enough responses (${g.suppressionReason ?? 'below threshold'})`
                          : `${g.overallEngagement.mean.toFixed(2)} / 5.00`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Privacy & Methodological Limitations
          </h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs text-slate-600">
            {report.limitations.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
