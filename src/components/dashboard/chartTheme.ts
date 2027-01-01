import type { AccessLevel } from '../../shared/types';

/**
 * Okabe-Ito colour-blind-safe palette paired with explicit text labels.
 */
export const OKABE_ITO = {
  blue: '#0072B2',
  bluishGreen: '#009E73',
  orange: '#E69F00',
  vermilion: '#D55E00',
  skyBlue: '#56B4E9',
  purple: '#CC79A7',
  neutralSlate: '#64748B',
} as const;

export interface ChartThemeTokens {
  gridStroke: string;
  axisStroke: string;
  tickFill: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
  mutedText: string;
  surfaceBg: string;
  bandFill: string;
}

export function getChartTheme(isDark: boolean): ChartThemeTokens {
  if (isDark) {
    return {
      gridStroke: '#334155',
      axisStroke: '#475569',
      tickFill: '#cbd5e1',
      tooltipBg: '#0f172a',
      tooltipBorder: '#334155',
      tooltipText: '#f8fafc',
      mutedText: '#94a3b8',
      surfaceBg: '#0f172a',
      bandFill: '#38bdf8',
    };
  }
  return {
    gridStroke: '#e2e8f0',
    axisStroke: '#cbd5e1',
    tickFill: '#475569',
    tooltipBg: '#ffffff',
    tooltipBorder: '#cbd5e1',
    tooltipText: '#0f172a',
    mutedText: '#64748b',
    surfaceBg: '#ffffff',
    bandFill: '#56B4E9',
  };
}

export interface DashboardRoleView {
  scoreCards: boolean;
  aiBriefing: boolean;
  trend: boolean;
  heatmap: boolean;
  divergingBars: boolean;
  priorityMatrix: boolean;
  themesChart: boolean;
  indiaMap: boolean;
  participationBars: boolean;
  initiativeDumbbell: boolean;
  actionsAndAlerts: boolean;
  showAlertList: boolean;
  hseOnly: boolean;
  canExport: boolean;
}

export function getDashboardRoleView(accessLevel: AccessLevel): DashboardRoleView {
  switch (accessLevel) {
    case 'cxo_director':
      // CXO: score cards, trend, map, priority matrix, actions
      return {
        scoreCards: true,
        aiBriefing: true,
        trend: true,
        heatmap: false,
        divergingBars: false,
        priorityMatrix: true,
        themesChart: false,
        indiaMap: true,
        participationBars: false,
        initiativeDumbbell: false,
        actionsAndAlerts: true,
        showAlertList: false,
        hseOnly: false,
        canExport: true,
      };
    case 'hse_head':
      // HSE Head: safety and welfare charts + alerts & actions
      return {
        scoreCards: true,
        aiBriefing: true,
        trend: true,
        heatmap: true,
        divergingBars: true,
        priorityMatrix: true,
        themesChart: true,
        indiaMap: true,
        participationBars: true,
        initiativeDumbbell: true,
        actionsAndAlerts: true,
        showAlertList: true,
        hseOnly: true,
        canExport: true,
      };
    case 'hr_analyst':
    case 'super_admin':
      // HR Analyst & Super Admin: everything
      return {
        scoreCards: true,
        aiBriefing: true,
        trend: true,
        heatmap: true,
        divergingBars: true,
        priorityMatrix: true,
        themesChart: true,
        indiaMap: true,
        participationBars: true,
        initiativeDumbbell: true,
        actionsAndAlerts: true,
        showAlertList: true,
        hseOnly: false,
        canExport: true,
      };
    case 'hr_site_partner':
      return {
        scoreCards: true,
        aiBriefing: true,
        trend: true,
        heatmap: true,
        divergingBars: true,
        priorityMatrix: true,
        themesChart: true,
        indiaMap: true,
        participationBars: true,
        initiativeDumbbell: true,
        actionsAndAlerts: true,
        showAlertList: true,
        hseOnly: false,
        canExport: false,
      };
    default:
      // Site, Department, Project & Regional Managers: full analytics strictly within permitted scope
      return {
        scoreCards: true,
        aiBriefing: true,
        trend: true,
        heatmap: true,
        divergingBars: true,
        priorityMatrix: true,
        themesChart: true,
        indiaMap: true,
        participationBars: true,
        initiativeDumbbell: true,
        actionsAndAlerts: true,
        showAlertList: false,
        hseOnly: false,
        canExport: false,
      };
  }
}

export function scoreStatusColor(mean: number): {
  hex: string;
  label: string;
} {
  if (mean >= 4.0) {
    return { hex: OKABE_ITO.bluishGreen, label: 'Strong (>=4.0)' };
  }
  if (mean >= 3.5) {
    return { hex: OKABE_ITO.blue, label: 'Steady (3.5–3.99)' };
  }
  if (mean >= 3.1) {
    return { hex: OKABE_ITO.orange, label: 'Watch (3.1–3.49)' };
  }
  return { hex: OKABE_ITO.vermilion, label: 'Priority (<3.1)' };
}
