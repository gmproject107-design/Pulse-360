import React, { useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Filter,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  Cadence,
  DashboardPayload,
  DashboardPeriod,
  Region,
} from '../../shared/types';
import { SearchableDepartmentSelect } from '../SearchableDepartmentSelect';

export interface DashboardFilterState {
  period: DashboardPeriod;
  region: Region | 'All';
  site: string;
  department: string;
  projectId: string;
  cadence: Cadence | 'All';
}

interface Props {
  filters: DashboardFilterState;
  available: DashboardPayload['availableFilters'];
  minGroupSize: number;
  minGroupSizeFloor: number;
  scopeSummary: string;
  canExport: boolean;
  onChangeFilters: (next: DashboardFilterState) => void;
  onChangeMinGroupSize: (k: number) => void;
  onReset: () => void;
  onExportCsv: () => void;
  onExportPdf: () => void;
  exportBusy?: boolean;
}

export const DashboardFilters: React.FC<Props> = ({
  filters,
  available,
  minGroupSize,
  minGroupSizeFloor,
  scopeSummary,
  canExport,
  onChangeFilters,
  onChangeMinGroupSize,
  onReset,
  onExportCsv,
  onExportPdf,
  exportBusy,
}) => {
  const [sheetOpen, setSheetOpen] = useState(false);

  const visibleSites =
    filters.region !== 'All'
      ? available.sites.filter((s) => s.region === filters.region)
      : available.sites;

  const visibleProjects = available.projects.filter((p) => {
    if (filters.region !== 'All' && p.region !== filters.region) return false;
    if (filters.site !== 'All' && p.site !== filters.site) return false;
    return true;
  });

  const activeFilterCount = [
    filters.period !== 'All',
    filters.region !== 'All',
    filters.site !== 'All',
    filters.department !== 'All',
    filters.projectId !== 'All',
    filters.cadence !== 'All',
  ].filter(Boolean).length;

  const updateField = <K extends keyof DashboardFilterState>(
    key: K,
    value: DashboardFilterState[K],
  ) => {
    const next = { ...filters, [key]: value };
    if (key === 'region' && value !== 'All') {
      const stillValidSite = available.sites.some(
        (s) => s.name === next.site && s.region === value,
      );
      if (!stillValidSite) next.site = 'All';
      const stillValidProj = available.projects.some(
        (p) => p.id === next.projectId && p.region === value,
      );
      if (!stillValidProj) next.projectId = 'All';
    }
    if (key === 'site' && value !== 'All') {
      const siteObj = available.sites.find((s) => s.name === value);
      if (siteObj) next.region = siteObj.region;
      const stillValidProj = available.projects.some(
        (p) => p.id === next.projectId && p.site === value,
      );
      if (!stillValidProj) next.projectId = 'All';
    }
    onChangeFilters(next);
  };

  const renderFilterControls = (prefix: string) => (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <div>
        <label
          htmlFor={`${prefix}-period`}
          className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
        >
          Period
        </label>
        <select
          id={`${prefix}-period`}
          aria-label="Filter by Period"
          value={filters.period}
          onChange={(e) => updateField('period', e.target.value as DashboardPeriod)}
          className="min-h-[42px] w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          {available.periods.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor={`${prefix}-region`}
          className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
        >
          Region
        </label>
        <select
          id={`${prefix}-region`}
          aria-label="Filter by Region"
          value={filters.region}
          onChange={(e) => updateField('region', e.target.value as Region | 'All')}
          className="min-h-[42px] w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          {available.regions.length > 1 && <option value="All">All Permitted Regions</option>}
          {available.regions.map((r) => (
            <option key={r} value={r}>
              {r} Region
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor={`${prefix}-site`}
          className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
        >
          Site
        </label>
        <select
          id={`${prefix}-site`}
          aria-label="Filter by Site"
          value={filters.site}
          onChange={(e) => updateField('site', e.target.value)}
          className="min-h-[42px] w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          {visibleSites.length > 1 && <option value="All">All Permitted Sites</option>}
          {visibleSites.map((s) => (
            <option key={s.id} value={s.name}>
              {s.name} ({s.region})
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor={`${prefix}-dept`}
          className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
        >
          Department
        </label>
        <SearchableDepartmentSelect
          compact
          value={filters.department}
          onChange={(val) => updateField('department', val)}
          departments={available.departments}
          departmentGroups={available.departmentGroups ?? []}
          extraOptions={
            available.departments.length > 1
              ? [{ value: 'All', label: 'All Permitted Departments' }]
              : []
          }
          testId={`${prefix}-dept-select`}
        />
      </div>

      <div>
        <label
          htmlFor={`${prefix}-project`}
          className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
        >
          Project
        </label>
        <select
          id={`${prefix}-project`}
          aria-label="Filter by Project"
          value={filters.projectId}
          onChange={(e) => updateField('projectId', e.target.value)}
          className="min-h-[42px] w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          {visibleProjects.length > 1 && <option value="All">All Permitted Projects</option>}
          {visibleProjects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} · {p.site}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor={`${prefix}-cadence`}
          className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
        >
          Cadence
        </label>
        <select
          id={`${prefix}-cadence`}
          aria-label="Filter by Cadence"
          value={filters.cadence}
          onChange={(e) => updateField('cadence', e.target.value as Cadence | 'All')}
          className="min-h-[42px] w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          <option value="All">Weekly + Monthly</option>
          <option value="weekly">Weekly Only</option>
          <option value="monthly">Monthly Only</option>
        </select>
      </div>
    </div>
  );

  return (
    <div>
      <section
        aria-label="Dashboard Header & Filters"
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              Continuous Sentiment & Site Welfare Analytics
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              {scopeSummary} · Min group size k={minGroupSize} ·{' '}
              {minGroupSize <= 1
                ? 'Small samples (<5) flagged · Comments hidden under 5'
                : 'Complementary suppression active · Comments hidden under 5'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="hidden items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 sm:inline-flex">
              <span>Min k</span>
              <input
                type="number"
                aria-label="Minimum group size threshold"
                min={minGroupSizeFloor}
                max={100}
                value={minGroupSize}
                onChange={(e) =>
                  onChangeMinGroupSize(
                    Math.max(minGroupSizeFloor, Number(e.target.value) || minGroupSizeFloor),
                  )
                }
                className="min-h-[38px] w-14 rounded-lg border border-slate-300 bg-white px-1.5 text-center font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </label>

            {canExport && (
              <>
                <button
                  type="button"
                  id="dashboard-export-csv"
                  onClick={onExportCsv}
                  disabled={exportBusy}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#0072B2] dark:text-[#56B4E9]" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  id="dashboard-export-pdf"
                  onClick={onExportPdf}
                  disabled={exportBusy}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>PDF</span>
                </button>
              </>
            )}

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={onReset}
                className="hidden min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 md:inline-flex"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset ({activeFilterCount})</span>
              </button>
            )}
          </div>
        </div>

        {/* Desktop Filter Bar */}
        <div className="mt-4 hidden md:block">{renderFilterControls('desktop')}</div>

        {/* Mobile Bottom Sheet Trigger Bar */}
        <div className="mt-3 flex items-center justify-between gap-2 md:hidden">
          <button
            type="button"
            id="mobile-filters-trigger"
            onClick={() => setSheetOpen(true)}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <SlidersHorizontal className="h-4 w-4 text-[#0072B2] dark:text-[#56B4E9]" />
            <span>
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount} active)` : ''} · k={minGroupSize}
            </span>
          </button>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </section>

      {/* Mobile Bottom Sheet Drawer */}
      {sheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Dashboard Filters"
          className="fixed inset-0 z-50 flex items-end bg-slate-950/60 md:hidden"
        >
          <div className="max-h-[85vh] w-full overflow-y-auto rounded-t-2xl border-t border-slate-200 bg-white p-4 pb-8 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-slate-800">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Filter className="h-4 w-4 text-[#0072B2] dark:text-[#56B4E9]" />
                <span>Scope & Dashboard Filters</span>
              </div>
              <button
                type="button"
                id="mobile-filters-close"
                onClick={() => setSheetOpen(false)}
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                aria-label="Close filters"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              {renderFilterControls('mobile')}
              <div>
                <label
                  htmlFor="mobile-min-k"
                  className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
                >
                  Minimum Group Size (k &gt;= {minGroupSizeFloor})
                </label>
                <input
                  id="mobile-min-k"
                  type="number"
                  min={minGroupSizeFloor}
                  max={100}
                  value={minGroupSize}
                  onChange={(e) =>
                    onChangeMinGroupSize(
                      Math.max(minGroupSizeFloor, Number(e.target.value) || minGroupSizeFloor),
                    )
                  }
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onReset();
                    setSheetOpen(false);
                  }}
                  className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Reset All
                </button>
                <button
                  type="button"
                  id="mobile-filters-apply"
                  onClick={() => setSheetOpen(false)}
                  className="min-h-[44px] flex-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white dark:bg-sky-600"
                >
                  Apply Filters
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
