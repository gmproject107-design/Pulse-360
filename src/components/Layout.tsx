import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckSquare,
  ClipboardCheck,
  FileSpreadsheet,
  Grid3X3,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  Settings,
  Shield,
  ShieldCheck,
  Sun,
  Timer,
  X,
} from 'lucide-react';
import type { ScreenId, UserSessionProfile } from '../shared/types';
import { ACCESS_LEVEL_LABELS } from '../server/accessControl';
import { OfflineIndicator } from './OfflineIndicator';
import { PWAInstallButton } from './PWAInstallButton';

interface NavItem {
  id: ScreenId;
  label: string;
  shortLabel: string;
  Icon: React.ComponentType<{ className?: string }>;
}

const ALL_NAV_ITEMS: NavItem[] = [
  { id: 'survey', label: 'Pulse Survey', shortLabel: 'Survey', Icon: ClipboardCheck },
  { id: 'dashboard', label: 'Analytics Dashboard', shortLabel: 'Dashboard', Icon: BarChart3 },
  { id: 'alerts', label: 'Shift Alerts', shortLabel: 'Alerts', Icon: AlertTriangle },
  { id: 'validation', label: 'Blind AI Validation', shortLabel: 'Validate', Icon: CheckSquare },
  { id: 'actions', label: 'HR & Site Actions', shortLabel: 'Actions', Icon: Activity },
  { id: 'reports', label: 'Monthly Reports', shortLabel: 'Reports', Icon: FileSpreadsheet },
  { id: 'admin', label: 'Admin Console', shortLabel: 'Admin', Icon: Settings },
  { id: 'security', label: 'Security Settings', shortLabel: 'Security', Icon: KeyRound },
  { id: 'auditor', label: 'Audit & Logs', shortLabel: 'Audit', Icon: ShieldCheck },
  { id: 'access_matrix', label: 'Access Matrix', shortLabel: 'Matrix', Icon: Grid3X3 },
  { id: 'governance', label: 'Governance & Pilot', shortLabel: 'Privacy', Icon: Shield },
];

interface Props {
  profile: UserSessionProfile;
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
  onLogout: () => void;
  idleSecondsRemaining: number;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  portalNotice?: string | null;
  onDismissPortalNotice?: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<Props> = ({
  profile,
  activeScreen,
  onNavigate,
  onLogout,
  idleSecondsRemaining,
  theme,
  onToggleTheme,
  portalNotice,
  onDismissPortalNotice,
  children,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);
  const visibleItems = ALL_NAV_ITEMS.filter((item) =>
    profile.allowedScreens.includes(item.id),
  );

  // Mobile bottom bar: up to 4 items directly, plus "More" if > 4 items
  const mobileDirect =
    visibleItems.length <= 4 ? visibleItems : visibleItems.slice(0, 3);
  const mobileOverflow =
    visibleItems.length <= 4 ? [] : visibleItems.slice(3);

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-white sm:text-base">
                Pulse360 EPC
              </span>
              <span className="truncate rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {ACCESS_LEVEL_LABELS[profile.accessLevel]}
              </span>
            </div>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {profile.displayLabel} · ID: <span className="font-mono font-semibold">{profile.employeeCode}</span> · Role: {profile.jobRole}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {(profile.sharedDeviceMode || idleSecondsRemaining <= 90) && (
              <div
                title="Shared kiosk auto-logout timer"
                className="hidden items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 font-mono text-[11px] text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200 sm:flex"
              >
                <Timer className="h-3.5 w-3.5" />
                <span className="tabular-nums">{formatCountdown(idleSecondsRemaining)}</span>
              </div>
            )}

            <button
              type="button"
              id="theme-toggle-btn"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              onClick={onToggleTheme}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5 text-slate-600" />}
              <span className="hidden lg:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>

            <PWAInstallButton />

            <button
              type="button"
              id="logout-btn"
              onClick={() => onLogout()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {profile.sharedDeviceMode ? 'Lock Device' : 'Sign Out'}
              </span>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-6 px-4 py-5 sm:px-6">
        {/* Desktop Sidebar */}
        <aside className="hidden w-60 shrink-0 md:block">
          <nav className="sticky top-20 space-y-1 rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            {visibleItems.map((item) => {
              const Icon = item.Icon;
              const active = activeScreen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-sky-600 dark:text-white'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Content */}
        <main className="min-w-0 flex-1 pb-20 md:pb-8">
          {portalNotice && (
            <div
              role="alert"
              className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
            >
              <span>{portalNotice}</span>
              {onDismissPortalNotice && (
                <button
                  type="button"
                  onClick={onDismissPortalNotice}
                  className="rounded px-2 py-1 text-[11px] font-semibold hover:bg-amber-100 dark:hover:bg-amber-900"
                >
                  Dismiss
                </button>
              )}
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white px-2 py-1 shadow-lg dark:border-slate-800 dark:bg-slate-900 md:hidden"
      >
        <div className="mx-auto flex max-w-md items-center justify-around">
          {mobileDirect.map((item) => {
            const Icon = item.Icon;
            const active = activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onNavigate(item.id);
                }}
                className={`flex min-h-[44px] min-w-[60px] flex-col items-center justify-center rounded-lg px-2 py-1 text-[11px] font-semibold ${
                  active ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-sky-600 dark:text-sky-400' : ''}`} />
                <span className="mt-0.5 truncate">{item.shortLabel}</span>
              </button>
            );
          })}
          {mobileOverflow.length > 0 && (
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              className="flex min-h-[44px] min-w-[60px] flex-col items-center justify-center rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
            >
              {moreOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              <span className="mt-0.5">More</span>
            </button>
          )}
        </div>
      </nav>

      {/* Mobile More Drawer */}
      {moreOpen && mobileOverflow.length > 0 && (
        <div className="fixed inset-0 z-40 flex items-end bg-slate-950/50 md:hidden">
          <div className="w-full rounded-t-2xl bg-white p-4 pb-20 shadow-2xl dark:border-t dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Permitted Views
              </span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="min-h-[44px] px-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {mobileOverflow.map((item) => {
                const Icon = item.Icon;
                const active = activeScreen === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onNavigate(item.id);
                    }}
                    className={`flex min-h-[48px] items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600'
                        : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
};
