import React, { useState } from 'react';
import { List, Lock, MapPin } from 'lucide-react';
import type { DashboardPayload, SuppressedGroupMetric } from '../../shared/types';
import { OKABE_ITO, scoreStatusColor } from './chartTheme';

interface Props {
  data: DashboardPayload;
  hseOnly: boolean;
  isDark: boolean;
  selectedSite: string;
  onDrillSite: (siteName: string) => void;
}

// Latitude / Longitude + label anchor for all 15 Indian EPC Sites
const SITE_COORDS: Record<
  string,
  { lat: number; lon: number; code: string; labelPos?: 'left' | 'right' | 'top' | 'bottom' }
> = {
  'Mumbai Head Office': { lat: 19.65, lon: 72.15, code: 'MUM', labelPos: 'left' },
  'Navi Mumbai': { lat: 18.85, lon: 73.15, code: 'NVM', labelPos: 'bottom' },
  Pune: { lat: 18.3, lon: 74.55, code: 'PUN', labelPos: 'right' },
  Ahmedabad: { lat: 23.02, lon: 72.57, code: 'AMD', labelPos: 'right' },
  'Delhi NCR': { lat: 28.61, lon: 77.21, code: 'DEL', labelPos: 'right' },
  Jaipur: { lat: 26.85, lon: 75.55, code: 'JAI', labelPos: 'left' },
  Lucknow: { lat: 26.85, lon: 80.95, code: 'LKO', labelPos: 'right' },
  Kolkata: { lat: 22.57, lon: 88.36, code: 'CCU', labelPos: 'right' },
  Bhubaneswar: { lat: 20.3, lon: 85.82, code: 'BBI', labelPos: 'right' },
  Visakhapatnam: { lat: 17.69, lon: 83.22, code: 'VTZ', labelPos: 'right' },
  Hyderabad: { lat: 17.39, lon: 78.49, code: 'HYD', labelPos: 'right' },
  Bengaluru: { lat: 12.97, lon: 77.35, code: 'BLR', labelPos: 'left' },
  Chennai: { lat: 13.08, lon: 80.35, code: 'MAA', labelPos: 'right' },
  Kochi: { lat: 9.93, lon: 76.27, code: 'COK', labelPos: 'right' },
  Guwahati: { lat: 26.14, lon: 91.74, code: 'GAU', labelPos: 'right' },
};

const REGION_FALLBACK_COORDS: Record<string, { lat: number; lon: number }> = {
  West: { lat: 20.6, lon: 73.8 },
  North: { lat: 27.4, lon: 78.1 },
  East: { lat: 21.8, lon: 86.9 },
  South: { lat: 14.2, lon: 78.6 },
  'North-East': { lat: 26.1, lon: 92.4 },
};

// Equirectangular projection tuned for India bounding box (lon 67.5..97.5, lat 6.5..37.5)
function projectIndia(lat: number, lon: number): { x: number; y: number } {
  const minLon = 67.5;
  const maxLon = 97.5;
  const minLat = 6.5;
  const maxLat = 37.5;
  const x = 24 + ((lon - minLon) / (maxLon - minLon)) * 372;
  const y = 434 - ((lat - minLat) / (maxLat - minLat)) * 408;
  return { x, y };
}

// Accurate simplified geo-projected India outline path (J&K -> Punjab/Rajasthan/Gujarat -> Konkan/Kerala -> Kanyakumari -> Coromandel/Bengal -> Sikkim/Arunachal/North-East)
const INDIA_OUTLINE_COORDS: Array<[number, number]> = [
  [35.5, 74.2],
  [37.0, 75.5],
  [35.6, 77.9],
  [34.2, 79.0],
  [32.1, 78.6],
  [30.2, 80.5],
  [28.9, 80.2],
  [27.5, 83.2],
  [26.7, 87.9],
  [27.9, 88.6],
  [26.9, 89.8],
  [27.8, 92.2],
  [29.1, 95.8],
  [28.0, 97.2],
  [26.5, 95.3],
  [24.3, 94.4],
  [22.1, 93.1],
  [23.7, 92.2],
  [24.5, 91.5],
  [25.2, 89.9],
  [26.1, 88.9],
  [22.0, 89.0],
  [21.6, 87.6],
  [19.7, 85.8],
  [17.6, 83.2],
  [15.8, 80.9],
  [13.1, 80.3],
  [10.2, 79.8],
  [8.1, 77.5],
  [9.8, 76.2],
  [12.8, 74.8],
  [16.2, 73.4],
  [19.1, 72.8],
  [21.1, 72.6],
  [21.5, 71.1],
  [20.8, 70.1],
  [22.5, 69.0],
  [23.8, 68.5],
  [24.4, 70.9],
  [26.9, 69.6],
  [29.4, 72.8],
  [31.8, 74.5],
  [33.8, 74.0],
];

const INDIA_SVG_PATH =
  INDIA_OUTLINE_COORDS.map(([lat, lon], idx) => {
    const p = projectIndia(lat, lon);
    return `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }).join(' ') + ' Z';

export const IndiaSiteMap: React.FC<Props> = ({
  data,
  hseOnly,
  isDark,
  selectedSite,
  onDrillSite,
}) => {
  const [viewMode, setViewMode] = useState<'map' | 'list'>('map');
  const [hovered, setHovered] = useState<SuppressedGroupMetric | null>(null);

  const metricForRow = (row: SuppressedGroupMetric) => {
    if (row.isSuppressed) return null;
    if (hseOnly) return row.dimensions?.safety ?? null;
    return row.overallEngagement;
  };

  const visibleRows = data.siteMetrics.filter((r) => !r.isSuppressed);
  const suppressedRows = data.siteMetrics.filter((r) => r.isSuppressed);
  const totalSiteN = visibleRows.reduce((s, r) => s + (r.responseCount ?? 0), 0);

  const sortedByScore = visibleRows
    .map((r) => ({ row: r, ci: metricForRow(r) }))
    .filter((x) => x.ci !== null)
    .sort((a, b) => b.ci!.mean - a.ci!.mean);

  const topSite = sortedByScore[0];
  const watchSite = sortedByScore[sortedByScore.length - 1];

  const whatThisMeans =
    visibleRows.length === 0
      ? 'Not enough responses yet: site-level scores are hidden until groups meet the minimum privacy threshold and complementary suppression checks.'
      : topSite && watchSite
      ? `${hseOnly ? 'Safety' : 'Overall engagement'} leads at ${topSite.row.site} (${topSite.ci!.mean.toFixed(2)}/5) while ${watchSite.row.site} is lowest (${watchSite.ci!.mean.toFixed(2)}/5); ${suppressedRows.length} site(s) are masked as "Not enough responses".`
      : `Showing ${visibleRows.length} published site(s). Tap any visible pin or row to drill down.`;

  return (
    <section
      aria-label="India Site Map and Site List"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <MapPin className="h-4 w-4 text-[#0072B2] dark:text-[#56B4E9]" />
            <span>
              India Site Footprint — {hseOnly ? 'Safety Scores' : 'Engagement Scores'}
            </span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Tap a visible site pin or row to filter the dashboard · Masked points cannot be drilled down
          </p>
        </div>

        <div
          role="group"
          aria-label="Toggle Map or List view"
          className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
        >
          <button
            type="button"
            id="india-view-map"
            onClick={() => setViewMode('map')}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition ${
              viewMode === 'map'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            <span>Map View</span>
          </button>
          <button
            type="button"
            id="india-view-list"
            onClick={() => setViewMode('list')}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition ${
              viewMode === 'list'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            <span>List View</span>
          </button>
        </div>
      </div>

      {/* Okabe-Ito Legend */}
      <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: OKABE_ITO.bluishGreen }} />
          Strong (&ge; 4.0)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: OKABE_ITO.blue }} />
          Steady (3.5–3.99)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: OKABE_ITO.orange }} />
          Watch (3.1–3.49)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: OKABE_ITO.vermilion }} />
          Priority (&lt; 3.1)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full border border-dashed border-slate-500 bg-slate-200 dark:bg-slate-700" />
          Not enough responses
        </span>
      </div>

      {viewMode === 'map' ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-12">
          <div className="relative flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/60 lg:col-span-7">
            <svg
              viewBox="0 0 420 460"
              className="h-[340px] w-full max-w-[400px] sm:h-[380px]"
              role="img"
              aria-label="Interactive India map of EPC site scores"
            >
              {/* Subtle lat/lon reference grid */}
              {[90, 180, 270, 360].map((y) => (
                <line
                  key={`h-${y}`}
                  x1={16}
                  x2={404}
                  y1={y}
                  y2={y}
                  stroke={isDark ? '#1e293b' : '#e2e8f0'}
                  strokeDasharray="2 4"
                />
              ))}
              {[90, 180, 270, 360].map((x) => (
                <line
                  key={`v-${x}`}
                  x1={x}
                  x2={x}
                  y1={16}
                  y2={444}
                  stroke={isDark ? '#1e293b' : '#e2e8f0'}
                  strokeDasharray="2 4"
                />
              ))}

              {/* India Silhouette */}
              <path
                d={INDIA_SVG_PATH}
                fill={isDark ? '#1e293b' : '#eef2f6'}
                stroke={isDark ? '#475569' : '#94a3b8'}
                strokeWidth={1.6}
                strokeLinejoin="round"
              />

              {/* Site Pins */}
              {data.siteMetrics.map((row) => {
                const siteName = row.site ?? row.key;
                const coord =
                  SITE_COORDS[siteName] ??
                  ({
                    ...(REGION_FALLBACK_COORDS[row.region ?? 'West'] ?? { lat: 21, lon: 78 }),
                    code: siteName.slice(0, 3).toUpperCase(),
                    labelPos: 'right' as const,
                  });
                const pos = projectIndia(coord.lat, coord.lon);
                const ci = metricForRow(row);
                const isSelected = selectedSite === siteName;
                const colorInfo = ci ? scoreStatusColor(ci.mean) : null;
                const lPos = coord.labelPos ?? 'right';
                const labelProps =
                  lPos === 'left'
                    ? { x: -13, y: 3.5, textAnchor: 'end' as const }
                    : lPos === 'bottom'
                    ? { x: -2, y: 19, textAnchor: 'middle' as const }
                    : lPos === 'top'
                    ? { x: 0, y: -14, textAnchor: 'middle' as const }
                    : { x: 13, y: 3.5, textAnchor: 'start' as const };

                return (
                  <g
                    key={siteName}
                    transform={`translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`}
                    onMouseEnter={() => setHovered(row)}
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => {
                      if (!row.isSuppressed) {
                        onDrillSite(selectedSite === siteName ? 'All' : siteName);
                      } else {
                        setHovered(row);
                      }
                    }}
                    className={row.isSuppressed ? 'cursor-not-allowed' : 'cursor-pointer'}
                    role="button"
                    tabIndex={0}
                    aria-disabled={row.isSuppressed}
                    aria-label={
                      row.isSuppressed
                        ? `${siteName}: Not enough responses`
                        : `${siteName}: ${ci?.mean.toFixed(2)} out of 5`
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (!row.isSuppressed) {
                          onDrillSite(selectedSite === siteName ? 'All' : siteName);
                        }
                      }
                    }}
                  >
                    {isSelected && (
                      <circle
                        r={15}
                        fill="none"
                        stroke={isDark ? '#38bdf8' : '#0f172a'}
                        strokeWidth={2}
                      />
                    )}
                    {row.isSuppressed ? (
                      <>
                        <circle
                          r={9.5}
                          fill={isDark ? '#334155' : '#e2e8f0'}
                          stroke={isDark ? '#94a3b8' : '#64748b'}
                          strokeWidth={1.5}
                          strokeDasharray="3 2"
                        />
                        <text
                          textAnchor="middle"
                          dy="3.5"
                          fontSize="9"
                          fontWeight="700"
                          fill={isDark ? '#cbd5e1' : '#475569'}
                        >
                          —
                        </text>
                      </>
                    ) : (
                      <>
                        <circle
                          r={10}
                          fill={colorInfo?.hex ?? OKABE_ITO.blue}
                          stroke={isDark ? '#0f172a' : '#ffffff'}
                          strokeWidth={2}
                        />
                        <text
                          textAnchor="middle"
                          dy="3.2"
                          fontSize="8.5"
                          fontWeight="700"
                          fill="#ffffff"
                        >
                          {ci ? ci.mean.toFixed(1) : ''}
                        </text>
                      </>
                    )}
                    <text
                      x={labelProps.x}
                      y={labelProps.y}
                      textAnchor={labelProps.textAnchor}
                      fontSize="9"
                      fontWeight={isSelected ? '700' : '600'}
                      fill={isDark ? '#e2e8f0' : '#1e293b'}
                    >
                      {coord.code}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Right Inspection Panel */}
          <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60 lg:col-span-5">
            {hovered ? (
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {hovered.region} Region · Site Detail
                </div>
                <div className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                  {hovered.site}
                </div>
                {hovered.isSuppressed ? (
                  <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <Lock className="h-3.5 w-3.5" />
                      <span>Not enough responses</span>
                    </div>
                    <p className="mt-1 text-[11px]">
                      {hovered.suppressionReason === 'complementary'
                        ? 'Hidden via complementary suppression so smaller peers cannot be derived by subtraction.'
                        : `Below minimum threshold (k=${data.minGroupSize}); rolled up to ${hovered.rolledUpTo ?? 'Region'}.`}
                    </p>
                  </div>
                ) : (
                  <div className="mt-3 space-y-2 text-xs">
                    <div className="flex justify-between border-b border-slate-200 pb-1.5 dark:border-slate-800">
                      <span className="text-slate-600 dark:text-slate-400">
                        {hseOnly ? 'Safety Mean (95% CI)' : 'Overall Mean (95% CI)'}
                      </span>
                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {metricForRow(hovered)?.mean.toFixed(2)} (
                        {metricForRow(hovered)?.lower.toFixed(2)}–
                        {metricForRow(hovered)?.upper.toFixed(2)})
                      </span>
                    </div>
                    <div className="flex justify-between border-b border-slate-200 pb-1.5 dark:border-slate-800">
                      <span className="text-slate-600 dark:text-slate-400">Responses / HC</span>
                      <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {hovered.responseCount} / {hovered.headcount} ({hovered.responseRate}%)
                      </span>
                    </div>
                    {hovered.responseCount !== null && hovered.responseCount > 0 && hovered.responseCount < 5 && (
                      <div className="rounded bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
                        Small sample, interpret with care
                      </div>
                    )}
                    <div className="flex justify-between border-b border-slate-200 pb-1.5 dark:border-slate-800">
                      <span className="text-slate-600 dark:text-slate-400">Safety / Welfare</span>
                      <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {hovered.dimensions?.safety.mean.toFixed(2)} /{' '}
                        {hovered.dimensions?.welfareFacilities.mean.toFixed(2)}
                      </span>
                    </div>
                    <p className="pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Click pin to drill down dashboard into {hovered.site}.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Regional Ranking Summary
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  Hover or tap any India site marker to inspect 95% CI scores, or drill down into a site.
                </p>
                <div className="mt-3 space-y-1.5">
                  {sortedByScore.slice(0, 5).map(({ row, ci }) => (
                    <button
                      key={row.key}
                      type="button"
                      onClick={() =>
                        onDrillSite(selectedSite === row.site ? 'All' : row.site ?? row.key)
                      }
                      className={`flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 text-left text-xs transition ${
                        selectedSite === row.site
                          ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600'
                          : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="truncate font-medium">{row.site}</span>
                      <span className="ml-2 font-mono font-semibold tabular-nums">
                        {ci?.mean.toFixed(2)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {suppressedRows.length > 0 && (
              <div className="rounded-md border border-slate-200 bg-white p-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                <strong className="text-slate-800 dark:text-slate-200">
                  Masked Sites ({suppressedRows.length}):
                </strong>{' '}
                {suppressedRows.map((s) => s.site).join(', ')} — Not enough responses
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Accessible List View */
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <tr>
                <th className="py-2 pr-3">Site</th>
                <th className="py-2 pr-3">Region</th>
                <th className="py-2 pr-3 text-right">Responses / HC</th>
                <th className="py-2 pr-3 text-right">
                  {hseOnly ? 'Safety (95% CI)' : 'Engagement (95% CI)'}
                </th>
                <th className="py-2 pr-3 text-right">Welfare</th>
                <th className="py-2 text-right">Drill-down</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.siteMetrics.map((row) => {
                const ci = metricForRow(row);
                const isSelected = selectedSite === row.site;
                return (
                  <tr
                    key={row.key}
                    className={
                      isSelected
                        ? 'bg-sky-50/70 dark:bg-sky-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">
                      {row.site}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                      {row.region}
                    </td>
                    {row.isSuppressed ? (
                      <td
                        colSpan={4}
                        className="py-2.5 text-slate-500 dark:text-slate-400"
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
                      <>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {row.responseCount} / {row.headcount} ({row.responseRate}%)
                          {row.responseCount !== null && row.responseCount > 0 && row.responseCount < 5 && (
                            <div className="font-sans text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                              Small sample, interpret with care
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          {ci?.mean.toFixed(2)}{' '}
                          <span className="font-normal text-slate-500 dark:text-slate-400">
                            ({ci?.lower.toFixed(2)}–{ci?.upper.toFixed(2)})
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {row.dimensions?.welfareFacilities.mean.toFixed(2)}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              onDrillSite(isSelected ? 'All' : row.site ?? row.key)
                            }
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                          >
                            {isSelected ? 'Clear' : 'Inspect'}
                          </button>
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Mandatory Chart Footer */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
        <span className="flex flex-wrap items-center gap-2 font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          <span>
            {visibleRows.length === 0
              ? 'Not enough responses'
              : `Responses: n = ${totalSiteN} across ${visibleRows.length} published sites`}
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
