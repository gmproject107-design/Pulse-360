import type {
  AccessLevel,
  AccessScope,
  Cadence,
  DashboardActionSummary,
  DashboardPayload,
  DashboardPeriod,
  DepartmentConfig,
  DepartmentGroupConfig,
  DimensionKey,
  DriverCorrelation,
  HRActionItem,
  HRInitiative,
  HeatmapRow,
  InitiativeImpactAnalysis,
  MonthlyReportPayload,
  PilotFeedbackRecord,
  ProjectConfig,
  QuestionDistribution,
  Region,
  ShiftAlert,
  SiteConfig,
  SuccessMetrics,
  SuppressedGroupMetric,
  SuppressionReason,
  SurveyQuestionConfig,
  SurveyRecord,
  ThemeAggregate,
  TrendPoint,
  ValidationItem,
} from '../shared/types.ts';
import {
  canViewAggregates,
  canViewAlerts,
  canViewValidation,
  describeUserScope,
  filterActionsByAccess,
  filterRecordsByAccess,
} from './accessControl.ts';
import { decryptComment } from './crypto.ts';
import {
  ALL_DIMENSIONS,
  DIMENSION_LABELS,
  DRIVER_DIMENSIONS,
  INITIAL_DEPARTMENT_GROUPS,
  REGIONS,
  SAFETY_WELFARE_THEMES,
  SHORT_DIMENSION_LABELS,
  formatMonthLabel,
} from './orgData.ts';
import {
  COMMENT_MIN_GROUP_SIZE,
  SMALL_SAMPLE_LABEL,
  SMALL_SAMPLE_THRESHOLD,
  apply1DComplementarySuppression,
  apply2DComplementarySuppression,
} from './privacy.ts';
import {
  confidenceInterval95,
  pearsonCorrelation,
  welchTTest,
} from './statistics.ts';

function computeDimensionsCI(records: SurveyRecord[]) {
  const result = {} as Record<DimensionKey, ReturnType<typeof confidenceInterval95>>;
  for (const dim of ALL_DIMENSIONS) {
    result[dim] = confidenceInterval95(records.map((r) => r.ratings[dim]));
  }
  return result;
}

function computeSentimentBreakdown(records: SurveyRecord[]) {
  let positive = 0;
  let neutral = 0;
  let negative = 0;
  for (const r of records) {
    const label = r.humanSentiment ?? r.aiSentiment;
    if (label === 'positive') positive += 1;
    else if (label === 'neutral') neutral += 1;
    else if (label === 'negative') negative += 1;
  }
  return {
    positive,
    neutral,
    negative,
    totalLabeled: positive + neutral + negative,
  };
}

function computeThemes(records: SurveyRecord[]): ThemeAggregate[] {
  const map = new Map<
    string,
    { count: number; positive: number; neutral: number; negative: number }
  >();
  let totalTagged = 0;
  for (const r of records) {
    const themes = r.humanThemes ?? r.aiThemes;
    const sentiment = r.humanSentiment ?? r.aiSentiment;
    if (!themes || themes.length === 0) continue;
    totalTagged += 1;
    for (const theme of themes) {
      const entry = map.get(theme) ?? {
        count: 0,
        positive: 0,
        neutral: 0,
        negative: 0,
      };
      entry.count += 1;
      if (sentiment === 'positive') entry.positive += 1;
      else if (sentiment === 'neutral') entry.neutral += 1;
      else if (sentiment === 'negative') entry.negative += 1;
      map.set(theme, entry);
    }
  }
  return Array.from(map.entries())
    .map(([theme, stats]) => ({
      theme,
      ...stats,
      sharePct:
        totalTagged > 0 ? Math.round((stats.count / totalTagged) * 1000) / 10 : 0,
      isSafetyOrWelfare: SAFETY_WELFARE_THEMES.has(theme),
    }))
    .sort((a, b) => b.count - a.count);
}

const HSE_DIMENSIONS: DimensionKey[] = ['safety', 'welfareFacilities', 'siteConditions'];

export function matchesPeriod(month: string, period?: DashboardPeriod): boolean {
  if (!period || period === 'All') return true;
  return month === period;
}

export interface DashboardFilter {
  period?: DashboardPeriod;
  site?: string | 'All';
  region?: Region | 'All';
  department?: string | 'All';
  projectId?: string | 'All';
  cadence?: Cadence | 'All';
  minGroupSize?: number;
}

export interface OrgContext {
  departmentGroups?: DepartmentGroupConfig[];
  departments: DepartmentConfig[];
  sites: SiteConfig[];
  projects: ProjectConfig[];
}

export function buildDashboardPayload(
  allRecords: SurveyRecord[],
  initiatives: HRInitiative[],
  org: OrgContext,
  accessLevel: AccessLevel,
  scope: AccessScope,
  filter: DashboardFilter,
  lastRefreshedAt: string,
  aiSummary: string | null,
  actions: HRActionItem[] = [],
  acknowledgedAlertIds: Set<string> = new Set(),
  surveyQuestions?: SurveyQuestionConfig[],
): DashboardPayload {
  if (!canViewAggregates(accessLevel)) {
    throw new Error(`Access level "${accessLevel}" is not permitted to view aggregate analytics.`);
  }

  const minGroupSize = Math.max(1, Math.floor(filter.minGroupSize ?? 1));
  const isSmallCount = (count: number) => count > 0 && count < SMALL_SAMPLE_THRESHOLD;
  const period: DashboardPeriod = filter.period ?? 'All';
  const regionFilter = filter.region ?? 'All';
  const siteFilter = filter.site ?? 'All';
  const deptFilter = filter.department ?? 'All';
  const projectFilter = filter.projectId ?? 'All';
  const cadenceFilter = filter.cadence ?? 'All';
  const isHse = accessLevel === 'hse_head';

  // For HSE Head, cross-site safety & welfare metrics span all sites; other roles strictly scoped
  const scopedBaseRecords = isHse
    ? allRecords
    : filterRecordsByAccess(allRecords, accessLevel, scope);

  const permittedSites = org.sites.filter((st) => {
    if (!st.active) return false;
    if (accessLevel === 'site_manager' || accessLevel === 'hr_site_partner') {
      return scope.assignedSites.includes(st.name);
    }
    if (accessLevel === 'regional_manager') {
      return scope.assignedRegions.includes(st.region);
    }
    if (accessLevel === 'dept_manager' && scope.assignedSites.length > 0) {
      return scope.assignedSites.includes(st.name);
    }
    if (accessLevel === 'project_manager') {
      const projSites = org.projects
        .filter((p) => scope.assignedProjects.includes(p.id))
        .map((p) => p.site);
      return projSites.includes(st.name);
    }
    return true;
  });

  const permittedRegions = REGIONS.filter((reg) =>
    permittedSites.some((s) => s.region === reg),
  );

  const permittedDepts = org.departments.filter((d) => {
    if (!d.active) return false;
    if (accessLevel === 'dept_manager') {
      return scope.assignedDepartments.includes(d.name);
    }
    return true;
  });

  const permittedProjects = org.projects.filter((p) => {
    if (!p.active) return false;
    if (accessLevel === 'project_manager') {
      return scope.assignedProjects.includes(p.id);
    }
    if (accessLevel === 'site_manager' || accessLevel === 'hr_site_partner') {
      return scope.assignedSites.includes(p.site);
    }
    if (accessLevel === 'regional_manager') {
      return scope.assignedRegions.includes(p.region);
    }
    if (accessLevel === 'dept_manager' && scope.assignedSites.length > 0) {
      return scope.assignedSites.includes(p.site);
    }
    return true;
  });

  // Records filtered by non-period slicers (for 6-month trend continuity)
  const nonPeriodFiltered = scopedBaseRecords.filter((r) => {
    if (siteFilter !== 'All' && r.site !== siteFilter) return false;
    if (regionFilter !== 'All' && r.region !== regionFilter) return false;
    if (deptFilter !== 'All' && r.department !== deptFilter) return false;
    if (projectFilter !== 'All' && r.projectId !== projectFilter) return false;
    if (cadenceFilter !== 'All' && r.cadence !== cadenceFilter) return false;
    return true;
  });

  // Fully filtered slice including selected period
  const filtered = nonPeriodFiltered.filter((r) => matchesPeriod(r.month, period));

  // Contextual breakdown universe (filtered by period & cadence so breakdowns reflect period selection)
  const periodCadenceScoped = scopedBaseRecords.filter((r) => {
    if (!matchesPeriod(r.month, period)) return false;
    if (cadenceFilter !== 'All' && r.cadence !== cadenceFilter) return false;
    return true;
  });

  // Eligible headcount inside permitted scope & filters
  let eligibleHeadcount = 0;
  for (const st of permittedSites) {
    if (siteFilter !== 'All' && st.name !== siteFilter) continue;
    if (regionFilter !== 'All' && st.region !== regionFilter) continue;
    eligibleHeadcount += st.headcount;
  }
  if (deptFilter !== 'All') {
    const deptObj = permittedDepts.find((d) => d.name === deptFilter);
    if (deptObj) {
      eligibleHeadcount = Math.min(eligibleHeadcount || deptObj.headcount, deptObj.headcount);
    }
  } else if (accessLevel === 'dept_manager' && scope.assignedDepartments.length > 0) {
    const deptHc = permittedDepts.reduce((s, d) => s + d.headcount, 0);
    eligibleHeadcount = Math.min(eligibleHeadcount || deptHc, deptHc);
  }
  if (projectFilter !== 'All') {
    const projObj = permittedProjects.find((p) => p.id === projectFilter);
    if (projObj) eligibleHeadcount = projObj.headcount;
  } else if (accessLevel === 'project_manager' && scope.assignedProjects.length > 0) {
    eligibleHeadcount = permittedProjects.reduce((s, p) => s + p.headcount, 0);
  }
  eligibleHeadcount = Math.max(eligibleHeadcount, filtered.length);

  // Compute global complementary suppression across ALL permitted sites (before regionFilter)
  // so narrowing Region='South' never unmasks a site like Kochi needed to protect Guwahati (North-East).
  const globalSiteGroups = permittedSites.map((st) => ({
    key: st.name,
    count: periodCadenceScoped.filter((r) => {
      if (r.site !== st.name) return false;
      if (deptFilter !== 'All' && r.department !== deptFilter) return false;
      if (projectFilter !== 'All' && r.projectId !== projectFilter) return false;
      return true;
    }).length,
  }));
  const globalSiteSupMap = new Map(
    apply1DComplementarySuppression(globalSiteGroups, minGroupSize).map((s) => [s.key, s]),
  );

  // 1D Site Breakdown with complementary suppression + rollup metadata
  const siteScopeForBreakdown =
    regionFilter !== 'All'
      ? permittedSites.filter((s) => s.region === regionFilter)
      : permittedSites;

  const siteGroups = siteScopeForBreakdown.map((st) => ({
    site: st,
    records: periodCadenceScoped.filter((r) => {
      if (r.site !== st.name) return false;
      if (deptFilter !== 'All' && r.department !== deptFilter) return false;
      if (projectFilter !== 'All' && r.projectId !== projectFilter) return false;
      return true;
    }),
  }));
  const siteSupStatus = apply1DComplementarySuppression(
    siteGroups.map((g) => ({ key: g.site.name, count: g.records.length })),
    minGroupSize,
  );
  const rolledUpSummaries: DashboardPayload['rolledUpSummaries'] = [];

  const siteMetrics: SuppressedGroupMetric[] = siteGroups.map((g, idx) => {
    const localSt = siteSupStatus[idx];
    const globalSt = globalSiteSupMap.get(g.site.name);
    const isSup = localSt.isSuppressed || Boolean(globalSt?.isSuppressed);
    const reason =
      localSt.suppressionReason ?? globalSt?.suppressionReason ?? null;

    if (isSup) {
      if (reason === 'below_threshold' && g.records.length > 0) {
        rolledUpSummaries.push({
          originalGroup: g.site.name,
          originalCount: g.records.length,
          rolledUpTo: `${g.site.region} Region`,
          rolledUpType: 'Region',
        });
      }
      return {
        key: g.site.name,
        site: g.site.name,
        region: g.site.region,
        rolledUpTo: reason === 'below_threshold' ? `${g.site.region} Region` : null,
        headcount: g.site.headcount,
        responseCount: null,
        responseRate: null,
        isSuppressed: true,
        suppressionReason: reason,
        overallEngagement: null,
        dimensions: null,
        sentimentBreakdown: null,
      };
    }
    const sb = computeSentimentBreakdown(g.records);
    return {
      key: g.site.name,
      site: g.site.name,
      region: g.site.region,
      rolledUpTo: null,
      headcount: g.site.headcount,
      responseCount: g.records.length,
      responseRate: Math.round((g.records.length / Math.max(1, g.site.headcount)) * 1000) / 10,
      isSuppressed: false,
      suppressionReason: null,
      isSmallSample: isSmallCount(g.records.length),
      overallEngagement: confidenceInterval95(
        g.records.map((r) => r.ratings.overallEngagement),
      ),
      dimensions: computeDimensionsCI(g.records),
      sentimentBreakdown: {
        positive: sb.positive,
        neutral: sb.neutral,
        negative: sb.negative,
      },
    };
  });

  // 1D Region Breakdown
  const regionGroups = permittedRegions.map((reg) => {
    const sitesInReg = permittedSites.filter((s) => s.region === reg);
    const recs = periodCadenceScoped.filter((r) => {
      if (r.region !== reg) return false;
      if (deptFilter !== 'All' && r.department !== deptFilter) return false;
      if (projectFilter !== 'All' && r.projectId !== projectFilter) return false;
      return true;
    });
    const hc = sitesInReg.reduce((sum, s) => sum + s.headcount, 0);
    return { region: reg, records: recs, headcount: hc };
  });

  const regSup = apply1DComplementarySuppression(
    regionGroups.map((g) => ({ key: g.region, count: g.records.length })),
    minGroupSize,
  );
  const regionMetrics: SuppressedGroupMetric[] = regionGroups.map((g, idx) => {
    const st = regSup[idx];
    if (st.isSuppressed) {
      return {
        key: g.region,
        region: g.region,
        headcount: g.headcount,
        responseCount: null,
        responseRate: null,
        isSuppressed: true,
        suppressionReason: st.suppressionReason,
        overallEngagement: null,
        dimensions: null,
        sentimentBreakdown: null,
      };
    }
    const sb = computeSentimentBreakdown(g.records);
    return {
      key: g.region,
      region: g.region,
      headcount: g.headcount,
      responseCount: g.records.length,
      responseRate: Math.round((g.records.length / Math.max(1, g.headcount)) * 1000) / 10,
      isSuppressed: false,
      suppressionReason: null,
      isSmallSample: isSmallCount(g.records.length),
      overallEngagement: confidenceInterval95(
        g.records.map((r) => r.ratings.overallEngagement),
      ),
      dimensions: computeDimensionsCI(g.records),
      sentimentBreakdown: {
        positive: sb.positive,
        neutral: sb.neutral,
        negative: sb.negative,
      },
    };
  });

  // 1D Grouped Department Breakdown & Subtraction-Proof Small-Department Group Rollup
  const activeDeptGroups = (
    org.departmentGroups && org.departmentGroups.length > 0
      ? org.departmentGroups
      : INITIAL_DEPARTMENT_GROUPS
  )
    .filter((g) => g.active)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const deptGroupById = new Map(activeDeptGroups.map((g) => [g.id, g]));

  const deptScopedEntries = permittedDepts.map((dept) => {
    const resolvedGroupId = deptGroupById.has(dept.groupId)
      ? dept.groupId
      : activeDeptGroups[0]?.id ?? 'grp-support';
    const resolvedGroupName =
      deptGroupById.get(resolvedGroupId)?.name ?? dept.groupName ?? 'SUPPORT';
    return {
      dept,
      groupId: resolvedGroupId,
      groupName: resolvedGroupName,
      records: periodCadenceScoped.filter((r) => {
        if (r.department !== dept.name) return false;
        if (regionFilter !== 'All' && r.region !== regionFilter) return false;
        if (siteFilter !== 'All' && r.site !== siteFilter) return false;
        if (projectFilter !== 'All' && r.projectId !== projectFilter) return false;
        return true;
      }),
    };
  });

  // Order groups cleanly (only groups that have at least one permitted department)
  const groupedDeptsBuckets = activeDeptGroups
    .map((group) => {
      const entries = deptScopedEntries.filter((e) => e.groupId === group.id);
      const records = entries.flatMap((e) => e.records);
      const headcount = entries.reduce((sum, e) => sum + e.dept.headcount, 0);
      return { group, entries, records, headcount };
    })
    .filter((b) => b.entries.length > 0);

  // Across-group 1D complementary suppression so small groups cannot be subtracted from Company total
  const groupSupStatus = apply1DComplementarySuppression(
    groupedDeptsBuckets.map((b) => ({ key: b.group.id, count: b.records.length })),
    minGroupSize,
  );
  const groupSupMap = new Map(groupSupStatus.map((s) => [s.key, s]));

  const departmentGroupMetrics: SuppressedGroupMetric[] = groupedDeptsBuckets.map((b, idx) => {
    const st = groupSupStatus[idx];
    if (st.isSuppressed) {
      return {
        key: b.group.id,
        department: b.group.name,
        groupId: b.group.id,
        groupName: b.group.name,
        rolledUpTo: st.suppressionReason === 'below_threshold' ? 'Company / Regional Aggregate' : null,
        headcount: b.headcount,
        responseCount: null,
        responseRate: null,
        isSuppressed: true,
        suppressionReason: st.suppressionReason,
        overallEngagement: null,
        dimensions: null,
        sentimentBreakdown: null,
      };
    }
    const sb = computeSentimentBreakdown(b.records);
    return {
      key: b.group.id,
      department: b.group.name,
      groupId: b.group.id,
      groupName: b.group.name,
      rolledUpTo: null,
      headcount: b.headcount,
      responseCount: b.records.length,
      responseRate: Math.round((b.records.length / Math.max(1, b.headcount)) * 1000) / 10,
      isSuppressed: false,
      suppressionReason: null,
      isSmallSample: isSmallCount(b.records.length),
      overallEngagement: confidenceInterval95(
        b.records.map((r) => r.ratings.overallEngagement),
      ),
      dimensions: computeDimensionsCI(b.records),
      sentimentBreakdown: {
        positive: sb.positive,
        neutral: sb.neutral,
        negative: sb.negative,
      },
    };
  });

  // Within-group department metrics + combined small-department rollup buckets
  const departmentMetrics: SuppressedGroupMetric[] = [];

  for (const bucket of groupedDeptsBuckets) {
    const parentSup = groupSupMap.get(bucket.group.id);
    const parentIsSuppressed = Boolean(parentSup?.isSuppressed);

    if (parentIsSuppressed) {
      // Mask every individual department inside a suppressed group so subtraction against Company Total never leaks
      for (const entry of bucket.entries) {
        const reason: SuppressionReason =
          entry.records.length < minGroupSize ? 'below_threshold' : 'complementary';
        if (entry.records.length > 0 && entry.records.length < minGroupSize) {
          rolledUpSummaries.push({
            originalGroup: entry.dept.shortName,
            originalCount: entry.records.length,
            rolledUpTo: `${bucket.group.name} -> Company / Regional Aggregate`,
            rolledUpType: 'Department',
          });
        }
        departmentMetrics.push({
          key: entry.dept.name,
          department: entry.dept.name,
          groupId: bucket.group.id,
          groupName: bucket.group.name,
          rolledUpTo:
            reason === 'below_threshold'
              ? `${bucket.group.name} -> Company / Regional Aggregate`
              : null,
          headcount: entry.dept.headcount,
          responseCount: null,
          responseRate: null,
          isSuppressed: true,
          suppressionReason: reason,
          overallEngagement: null,
          dimensions: null,
          sentimentBreakdown: null,
        });
      }
      continue;
    }

    // Parent group meets >= minGroupSize and is published.
    // Combine small departments (< minGroupSize) inside this group under the group heading,
    // plus within-group complementary suppression when the small pool < minGroupSize.
    const rollupBucketLabel = `${bucket.group.name} — Other Small Departments`;
    const smallNonZero = bucket.entries.filter(
      (e) => e.records.length > 0 && e.records.length < minGroupSize,
    );
    const largeEligible = bucket.entries
      .filter((e) => e.records.length >= minGroupSize)
      .slice()
      .sort((a, b) => a.records.length - b.records.length);

    const hiddenMap = new Map<string, SuppressionReason>();
    for (const e of bucket.entries) {
      if (e.records.length < minGroupSize) {
        hiddenMap.set(e.dept.name, 'below_threshold');
      }
    }

    let rollupPool = [...smallNonZero];
    let rollupSum = rollupPool.reduce((sum, e) => sum + e.records.length, 0);

    // If non-empty small departments exist and either their combined count < minGroupSize
    // or only 1 small department exists (whose count would be exposed via subtraction from Group total),
    // absorb smallest eligible department(s) in this group into the rollup pool as complementary suppression.
    let largeIdx = 0;
    while (
      smallNonZero.length > 0 &&
      (rollupSum < minGroupSize || rollupPool.length < 2) &&
      largeIdx < largeEligible.length
    ) {
      const compEntry = largeEligible[largeIdx++];
      hiddenMap.set(compEntry.dept.name, 'complementary');
      rollupPool.push(compEntry);
      rollupSum += compEntry.records.length;
    }

    for (const entry of bucket.entries) {
      const reason = hiddenMap.get(entry.dept.name);
      if (reason) {
        if (reason === 'below_threshold' && entry.records.length > 0) {
          rolledUpSummaries.push({
            originalGroup: entry.dept.shortName,
            originalCount: entry.records.length,
            rolledUpTo: rollupBucketLabel,
            rolledUpType: 'Department',
          });
        }
        departmentMetrics.push({
          key: entry.dept.name,
          department: entry.dept.name,
          groupId: bucket.group.id,
          groupName: bucket.group.name,
          rolledUpTo: reason === 'below_threshold' ? rollupBucketLabel : null,
          headcount: entry.dept.headcount,
          responseCount: null,
          responseRate: null,
          isSuppressed: true,
          suppressionReason: reason,
          overallEngagement: null,
          dimensions: null,
          sentimentBreakdown: null,
        });
      } else {
        const sb = computeSentimentBreakdown(entry.records);
        departmentMetrics.push({
          key: entry.dept.name,
          department: entry.dept.name,
          groupId: bucket.group.id,
          groupName: bucket.group.name,
          rolledUpTo: null,
          headcount: entry.dept.headcount,
          responseCount: entry.records.length,
          responseRate:
            Math.round((entry.records.length / Math.max(1, entry.dept.headcount)) * 1000) / 10,
          isSuppressed: false,
          suppressionReason: null,
          isSmallSample: isSmallCount(entry.records.length),
          overallEngagement: confidenceInterval95(
            entry.records.map((r) => r.ratings.overallEngagement),
          ),
          dimensions: computeDimensionsCI(entry.records),
          sentimentBreakdown: {
            positive: sb.positive,
            neutral: sb.neutral,
            negative: sb.negative,
          },
        });
      }
    }

    // Emit the combined small-department rollup bucket under this group heading when safe (>= minGroupSize and >= 2 departments)
    if (rollupPool.length >= 2 && rollupSum >= minGroupSize) {
      const rollupRecords = rollupPool.flatMap((e) => e.records);
      const rollupHc = rollupPool.reduce((sum, e) => sum + e.dept.headcount, 0);
      const sb = computeSentimentBreakdown(rollupRecords);
      departmentMetrics.push({
        key: `rollup::${bucket.group.id}`,
        department: rollupBucketLabel,
        groupId: bucket.group.id,
        groupName: bucket.group.name,
        isRollupBucket: true,
        rolledUpTo: null,
        headcount: rollupHc,
        responseCount: rollupRecords.length,
        responseRate:
          Math.round((rollupRecords.length / Math.max(1, rollupHc)) * 1000) / 10,
        isSuppressed: false,
        suppressionReason: null,
        isSmallSample: isSmallCount(rollupRecords.length),
        overallEngagement: confidenceInterval95(
          rollupRecords.map((r) => r.ratings.overallEngagement),
        ),
        dimensions: computeDimensionsCI(rollupRecords),
        sentimentBreakdown: {
          positive: sb.positive,
          neutral: sb.neutral,
          negative: sb.negative,
        },
      });
    }
  }

  // 1D Project Breakdown (prevents single-project filter bypass)
  const projScopeForBreakdown = permittedProjects.filter((p) => {
    if (regionFilter !== 'All' && p.region !== regionFilter) return false;
    if (siteFilter !== 'All' && p.site !== siteFilter) return false;
    return true;
  });
  const projGroups = projScopeForBreakdown.map((proj) => ({
    proj,
    records: periodCadenceScoped.filter((r) => {
      if (r.projectId !== proj.id) return false;
      if (deptFilter !== 'All' && r.department !== deptFilter) return false;
      return true;
    }),
  }));
  const projSup = apply1DComplementarySuppression(
    projGroups.map((g) => ({ key: g.proj.id, count: g.records.length })),
    minGroupSize,
  );
  const projectMetrics: SuppressedGroupMetric[] = projGroups.map((g, idx) => {
    const st = projSup[idx];
    if (st.isSuppressed) {
      return {
        key: g.proj.id,
        projectId: g.proj.id,
        site: g.proj.site,
        region: g.proj.region,
        headcount: g.proj.headcount,
        responseCount: null,
        responseRate: null,
        isSuppressed: true,
        suppressionReason: st.suppressionReason,
        overallEngagement: null,
        dimensions: null,
        sentimentBreakdown: null,
      };
    }
    const sb = computeSentimentBreakdown(g.records);
    return {
      key: g.proj.id,
      projectId: g.proj.id,
      site: g.proj.site,
      region: g.proj.region,
      headcount: g.proj.headcount,
      responseCount: g.records.length,
      responseRate: Math.round((g.records.length / Math.max(1, g.proj.headcount)) * 1000) / 10,
      isSuppressed: false,
      suppressionReason: null,
      isSmallSample: isSmallCount(g.records.length),
      overallEngagement: confidenceInterval95(
        g.records.map((r) => r.ratings.overallEngagement),
      ),
      dimensions: computeDimensionsCI(g.records),
      sentimentBreakdown: {
        positive: sb.positive,
        neutral: sb.neutral,
        negative: sb.negative,
      },
    };
  });

  // 2D Matrix (Department x Region) — iterative complementary suppression
  const regionKeys = regionGroups.map((r) => r.region);
  const deptKeys = permittedDepts.map((d) => d.name);
  const matrixInput = [];
  const cellMap = new Map<string, SurveyRecord[]>();
  for (const deptName of deptKeys) {
    for (const reg of regionKeys) {
      const recs = periodCadenceScoped.filter(
        (r) => r.department === deptName && r.region === reg,
      );
      cellMap.set(`${deptName}::${reg}`, recs);
      matrixInput.push({ rowKey: deptName, colKey: reg, count: recs.length });
    }
  }
  const matrixSup = apply2DComplementarySuppression(
    matrixInput,
    deptKeys,
    regionKeys,
    minGroupSize,
  );
  const matrixCells: SuppressedGroupMetric[] = matrixSup.map((st) => {
    const key = `${st.rowKey}::${st.colKey}`;
    const cellRecs = cellMap.get(key) ?? [];
    const deptCfg = org.departments.find((d) => d.name === st.rowKey);
    const approxHc = Math.max(
      cellRecs.length,
      Math.round((deptCfg?.headcount ?? 25) / Math.max(1, regionKeys.length)),
    );
    if (st.isSuppressed) {
      return {
        key,
        department: st.rowKey,
        region: st.colKey as Region,
        rolledUpTo:
          st.suppressionReason === 'below_threshold' ? st.rowKey : null,
        headcount: approxHc,
        responseCount: null,
        responseRate: null,
        isSuppressed: true,
        suppressionReason: st.suppressionReason,
        overallEngagement: null,
        dimensions: null,
        sentimentBreakdown: null,
      };
    }
    const sb = computeSentimentBreakdown(cellRecs);
    return {
      key,
      department: st.rowKey,
      region: st.colKey as Region,
      rolledUpTo: null,
      headcount: approxHc,
      responseCount: cellRecs.length,
      responseRate: Math.round((cellRecs.length / Math.max(1, approxHc)) * 1000) / 10,
      isSuppressed: false,
      suppressionReason: null,
      isSmallSample: isSmallCount(cellRecs.length),
      overallEngagement: confidenceInterval95(
        cellRecs.map((r) => r.ratings.overallEngagement),
      ),
      dimensions: computeDimensionsCI(cellRecs),
      sentimentBreakdown: {
        positive: sb.positive,
        neutral: sb.neutral,
        negative: sb.negative,
      },
    };
  });

  const belowThresholdCount = matrixCells.filter(
    (c) => c.suppressionReason === 'below_threshold',
  ).length;
  const complementaryCount = matrixCells.filter(
    (c) => c.suppressionReason === 'complementary',
  ).length;

  // Anti-bypass filter suppression check: if ANY active filter targets a group suppressed directly or via complementary suppression, suppress the entire slice!
  let sliceSuppressionReason: SuppressionReason =
    filtered.length < minGroupSize ? 'below_threshold' : null;
  if (!sliceSuppressionReason && regionFilter !== 'All') {
    const rMetric = regionMetrics.find((m) => m.region === regionFilter);
    if (rMetric?.isSuppressed) sliceSuppressionReason = rMetric.suppressionReason;
  }
  if (!sliceSuppressionReason && siteFilter !== 'All') {
    const sMetric = siteMetrics.find((m) => m.site === siteFilter);
    const gSiteSup = globalSiteSupMap.get(siteFilter);
    if (sMetric?.isSuppressed) {
      sliceSuppressionReason = sMetric.suppressionReason;
    } else if (gSiteSup?.isSuppressed) {
      sliceSuppressionReason = gSiteSup.suppressionReason;
    }
  }
  if (!sliceSuppressionReason && deptFilter !== 'All') {
    const dMetric = departmentMetrics.find((m) => m.department === deptFilter);
    if (dMetric?.isSuppressed) sliceSuppressionReason = dMetric.suppressionReason;
  }
  if (!sliceSuppressionReason && projectFilter !== 'All') {
    const pMetric = projectMetrics.find((m) => m.projectId === projectFilter);
    if (pMetric?.isSuppressed) sliceSuppressionReason = pMetric.suppressionReason;
  }

  // Monthly Trends (derived dynamically from real submission months, requiring >=2 eligible periods to chart)
  const distinctMonths = Array.from(
    new Set(nonPeriodFiltered.map((r) => r.month).filter(Boolean)),
  ).sort();
  const periodOptions: Array<{ value: DashboardPeriod; label: string }> = [
    { value: 'All', label: 'All Periods' },
    ...distinctMonths
      .slice()
      .reverse()
      .map((m) => ({ value: m, label: formatMonthLabel(m, 'long') })),
  ];

  const monthBuckets = distinctMonths.map((m) => ({
    period: m,
    records: nonPeriodFiltered.filter((r) => r.month === m),
  }));
  const monthSup = apply1DComplementarySuppression(
    monthBuckets.map((b) => ({ key: b.period, count: b.records.length })),
    minGroupSize,
  );
  const groupDimensionSuppressed =
    sliceSuppressionReason === 'complementary' ||
    (sliceSuppressionReason === 'below_threshold' && period === 'All');

  if (!sliceSuppressionReason && period !== 'All') {
    const selectedMonthSup = monthSup.find((m) => m.key === period);
    if (!selectedMonthSup || selectedMonthSup.isSuppressed) {
      sliceSuppressionReason = selectedMonthSup?.suppressionReason ?? 'below_threshold';
    }
  }

  const sliceSuppressed = sliceSuppressionReason !== null;

  const trends: TrendPoint[] = monthBuckets.map((b, idx) => {
    const st = monthSup[idx];
    if (groupDimensionSuppressed || st.isSuppressed) {
      return {
        period: b.period,
        label: formatMonthLabel(b.period, 'short'),
        responseCount: null,
        isSuppressed: true,
        overallEngagement: null,
        workload: null,
        safety: null,
        welfareFacilities: null,
        positiveShare: null,
      };
    }
    const sb = computeSentimentBreakdown(b.records);
    return {
      period: b.period,
      label: formatMonthLabel(b.period, 'short'),
      responseCount: b.records.length,
      isSuppressed: false,
      isSmallSample: isSmallCount(b.records.length),
      overallEngagement: confidenceInterval95(
        b.records.map((r) => r.ratings.overallEngagement),
      ),
      workload: confidenceInterval95(b.records.map((r) => r.ratings.workload)),
      safety: confidenceInterval95(b.records.map((r) => r.ratings.safety)),
      welfareFacilities: confidenceInterval95(
        b.records.map((r) => r.ratings.welfareFacilities),
      ),
      positiveShare:
        sb.totalLabeled > 0
          ? Math.round((sb.positive / sb.totalLabeled) * 1000) / 10
          : null,
    };
  });

  const eligiblePeriodsCount = trends.filter((t) => !t.isSuppressed).length;
  const hasEligibleTrend = eligiblePeriodsCount >= 2;

  // Heatmap Dimensions (HSE Head sees Safety/Welfare/Site Conditions; others see all 10 drivers)
  const heatmapDimKeys: DimensionKey[] = isHse ? HSE_DIMENSIONS : DRIVER_DIMENSIONS;
  const heatmapDimensionsMeta = heatmapDimKeys.map((k) => ({
    key: k,
    label: DIMENSION_LABELS[k],
    shortLabel: SHORT_DIMENSION_LABELS[k],
  }));

  const buildHeatmapRows = (
    metrics: SuppressedGroupMetric[],
    type: 'site' | 'department',
  ): HeatmapRow[] =>
    metrics.map((m) => {
      const label =
        type === 'site'
          ? m.site ?? m.key
          : m.isRollupBucket
          ? m.department ?? m.key
          : org.departments.find((d) => d.name === m.department)?.shortName ?? m.key;
      return {
        key: m.key,
        label,
        region: m.region,
        groupId: m.groupId,
        groupName: m.groupName,
        isRollupBucket: m.isRollupBucket,
        headcount: m.headcount,
        responseCount: m.responseCount,
        isSuppressed: m.isSuppressed,
        suppressionReason: m.suppressionReason,
        isSmallSample: m.isSmallSample,
        rolledUpTo: m.rolledUpTo,
        cells: heatmapDimKeys.map((dim) => {
          if (m.isSuppressed || !m.dimensions) {
            return {
              dimension: dim,
              dimensionLabel: SHORT_DIMENSION_LABELS[dim],
              isSuppressed: true,
              suppressionReason: m.suppressionReason,
              mean: null,
              n: null,
            };
          }
          const ci = m.dimensions[dim];
          return {
            dimension: dim,
            dimensionLabel: SHORT_DIMENSION_LABELS[dim],
            isSuppressed: false,
            suppressionReason: null,
            mean: ci.mean,
            n: ci.n,
          };
        }),
      };
    });

  // Diverging Stacked Bars: 1-5 rating distribution per active question
  const activeQuestionSet = new Set(
    (surveyQuestions?.filter((q) => q.active).map((q) => q.id) ?? ALL_DIMENSIONS),
  );
  const distributionDimensions: DimensionKey[] = isHse
    ? HSE_DIMENSIONS
    : ALL_DIMENSIONS.filter((d) => activeQuestionSet.has(d));

  const questionDistributions: QuestionDistribution[] = sliceSuppressed
    ? []
    : distributionDimensions.map((dim) => {
        const counts: [number, number, number, number, number] = [0, 0, 0, 0, 0];
        let sum = 0;
        for (const r of filtered) {
          const val = Math.max(1, Math.min(5, Math.round(r.ratings[dim])));
          counts[val - 1] += 1;
          sum += r.ratings[dim];
        }
        const n = filtered.length;
        const pcts = counts.map((c) =>
          n > 0 ? Math.round((c / n) * 1000) / 10 : 0,
        ) as [number, number, number, number, number];
        return {
          dimension: dim,
          label: DIMENSION_LABELS[dim],
          shortLabel: SHORT_DIMENSION_LABELS[dim],
          n,
          mean: n > 0 ? Math.round((sum / n) * 100) / 100 : 0,
          counts,
          pcts,
        };
      });

  // Drivers (Priority Matrix)
  const overallVec = filtered.map((r) => r.ratings.overallEngagement);
  const driverSourceDims = isHse ? HSE_DIMENSIONS : DRIVER_DIMENSIONS;
  const drivers: DriverCorrelation[] = sliceSuppressed
    ? []
    : driverSourceDims
        .map((dim) => {
          const vec = filtered.map((r) => r.ratings[dim]);
          const ci = confidenceInterval95(vec);
          return {
            dimension: dim,
            label: DIMENSION_LABELS[dim],
            correlation: pearsonCorrelation(vec, overallVec),
            meanScore: ci.mean,
            ciLower: ci.lower,
            ciUpper: ci.upper,
          };
        })
        .sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));

  // HR Initiatives & Org Events Before/After (only published when >=2 eligible periods AND both windows meet minGroupSize)
  const initiativeAnalyses: InitiativeImpactAnalysis[] = initiatives
    .filter((init) => {
      if (
        isHse &&
        init.targetDimension !== 'safety' &&
        init.targetDimension !== 'welfareFacilities' &&
        init.targetDimension !== 'siteConditions'
      ) {
        return false;
      }
      if (accessLevel === 'site_manager' || accessLevel === 'hr_site_partner') {
        return init.site === 'All Sites' || scope.assignedSites.includes(init.site);
      }
      if (accessLevel === 'regional_manager') {
        return (
          init.region === 'All Regions' ||
          scope.assignedRegions.includes(init.region as Region)
        );
      }
      return true;
    })
    .map((init) => {
      const scoped = scopedBaseRecords.filter((r) => {
        if (init.department !== 'All Departments' && r.department !== init.department) return false;
        if (init.site !== 'All Sites' && r.site !== init.site) return false;
        if (init.region !== 'All Regions' && r.region !== init.region) return false;
        if (regionFilter !== 'All' && r.region !== regionFilter) return false;
        if (siteFilter !== 'All' && r.site !== siteFilter) return false;
        if (deptFilter !== 'All' && r.department !== deptFilter) return false;
        if (projectFilter !== 'All' && r.projectId !== projectFilter) return false;
        return true;
      });
      // Group strictly by cycle/month so exact submission dates never split or identify individual responses
      const beforeRecs = scoped.filter((r) => r.month < init.launchMonth);
      const afterRecs = scoped.filter((r) => r.month >= init.launchMonth);
      const distinctInitPeriods = new Set([
        ...beforeRecs.map((r) => r.month),
        ...afterRecs.map((r) => r.month),
      ]);

      if (
        !hasEligibleTrend ||
        distinctInitPeriods.size < 2 ||
        beforeRecs.length < minGroupSize ||
        afterRecs.length < minGroupSize
      ) {
        return {
          initiative: init,
          isSuppressed: true,
          suppressionReason: 'below_threshold',
          before: null,
          after: null,
          delta: null,
          tStat: null,
          df: null,
          pValue: null,
          significant: false,
        };
      }
      const beforeVals = beforeRecs.map((r) => r.ratings[init.targetDimension]);
      const afterVals = afterRecs.map((r) => r.ratings[init.targetDimension]);
      const test = welchTTest(beforeVals, afterVals);
      return {
        initiative: init,
        isSuppressed: false,
        suppressionReason: null,
        before: confidenceInterval95(beforeVals),
        after: confidenceInterval95(afterVals),
        delta: test.delta,
        tStat: test.tStat,
        df: test.df,
        pValue: test.pValue,
        significant: test.significant,
      };
    });

  const hasEligibleBeforeAfter =
    hasEligibleTrend && initiativeAnalyses.some((item) => !item.isSuppressed);

  // Themes (HSE Head sees strictly Safety & Welfare themes)
  const rawThemes = sliceSuppressed ? [] : computeThemes(filtered);
  const themes = isHse
    ? rawThemes.filter((t) => t.isSafetyOrWelfare)
    : rawThemes;

  const hseCrossSiteThemes =
    isHse || accessLevel === 'hr_analyst' || accessLevel === 'super_admin'
      ? computeThemes(filtered.length > 0 && !sliceSuppressed ? filtered : allRecords).filter(
          (t) => t.isSafetyOrWelfare,
        )
      : [];
  const hseCrossSiteSafetyMetrics =
    isHse || accessLevel === 'hr_analyst' || accessLevel === 'super_admin'
      ? siteMetrics
      : [];

  const sentimentBreakdown = sliceSuppressed ? null : computeSentimentBreakdown(filtered);
  const positiveSentimentPct =
    sentimentBreakdown && sentimentBreakdown.totalLabeled > 0
      ? Math.round((sentimentBreakdown.positive / sentimentBreakdown.totalLabeled) * 1000) / 10
      : null;

  // Scoped Actions & Overdue Telemetry
  const refDate = new Date().toISOString().slice(0, 10);

  const scopedActions = filterActionsByAccess(actions, accessLevel, scope).filter((a) => {
    if (regionFilter !== 'All' && a.region !== 'All Regions' && a.region !== regionFilter) {
      return false;
    }
    if (siteFilter !== 'All' && a.site !== 'All Sites' && a.site !== siteFilter) {
      return false;
    }
    if (deptFilter !== 'All' && a.department !== 'Cross-Company' && a.department !== deptFilter) {
      return false;
    }
    if (projectFilter !== 'All' && a.projectId !== 'All Projects' && a.projectId !== projectFilter) {
      return false;
    }
    return true;
  });

  const actionStatusSummary: DashboardActionSummary = {
    total: scopedActions.length,
    open: scopedActions.filter((a) => a.status === 'Open').length,
    inProgress: scopedActions.filter((a) => a.status === 'In Progress').length,
    completed: scopedActions.filter((a) => a.status === 'Completed').length,
    deferred: scopedActions.filter((a) => a.status === 'Deferred').length,
    overdue: scopedActions.filter((a) => a.status !== 'Completed' && a.dueDate < refDate).length,
  };

  // Scoped Shift Alerts (only populated when role is permitted by Access Matrix)
  const canSeeAlerts = canViewAlerts(accessLevel);
  const allPermittedAlerts = canSeeAlerts
    ? detectShiftAlerts(
        allRecords,
        org,
        accessLevel,
        scope,
        minGroupSize,
        acknowledgedAlertIds,
        actions,
      )
    : [];

  const scopedAlerts = sliceSuppressed
    ? []
    : allPermittedAlerts.filter((al) => {
        if (regionFilter !== 'All' && al.region !== regionFilter) return false;
        if (siteFilter !== 'All' && al.site !== siteFilter) return false;
        if (deptFilter !== 'All' && al.department !== deptFilter) return false;
        return true;
      });
  const openAlertsCount = !canSeeAlerts || sliceSuppressed
    ? null
    : scopedAlerts.filter((al) => !al.acknowledged).length;

  const sparklines = {
    months: hasEligibleTrend ? trends.map((t) => t.label) : [],
    engagement: hasEligibleTrend
      ? trends.map((t) => (t.isSuppressed ? null : t.overallEngagement?.mean ?? null))
      : [],
    participationPct: hasEligibleTrend
      ? trends.map((t) =>
          t.isSuppressed || t.responseCount === null
            ? null
            : Math.round((t.responseCount / Math.max(1, eligibleHeadcount)) * 1000) / 10,
        )
      : [],
    positivePct: hasEligibleTrend
      ? trends.map((t) => (t.isSuppressed ? null : t.positiveShare))
      : [],
    openAlerts: [] as Array<number | null>,
    overdueActions: hasEligibleTrend
      ? trends.map((t) =>
          scopedActions.filter(
            (a) =>
              a.status !== 'Completed' &&
              a.createdAt.slice(0, 7) <= t.period &&
              a.dueDate < (t.period === refDate.slice(0, 7) ? refDate : `${t.period}-28`),
          ).length,
        )
      : [],
  };

  const overallEngagement = sliceSuppressed ? null : confidenceInterval95(overallVec);
  const overallParticipationPct = sliceSuppressed
    ? null
    : Math.round((filtered.length / Math.max(1, eligibleHeadcount)) * 1000) / 10;

  const isSliceSmallSample = !sliceSuppressed && isSmallCount(filtered.length);

  return {
    accessLevel,
    scopeSummary: describeUserScope({ accessLevel, scope }),
    minGroupSize,
    commentMinGroupSize: Math.max(COMMENT_MIN_GROUP_SIZE, minGroupSize),
    smallSampleThreshold: SMALL_SAMPLE_THRESHOLD,
    isSmallSample: isSliceSmallSample,
    smallSampleNotice: isSliceSmallSample ? SMALL_SAMPLE_LABEL : null,
    isSliceSuppressed: sliceSuppressed,
    sliceSuppressionReason,
    appliedFilters: {
      period,
      region: regionFilter,
      site: siteFilter,
      department: deptFilter,
      projectId: projectFilter,
      cadence: cadenceFilter,
    },
    availableFilters: {
      periods: periodOptions,
      regions: permittedRegions,
      sites: permittedSites.map((s) => ({ id: s.id, name: s.name, region: s.region })),
      departments: permittedDepts.map((d) => ({
        id: d.id,
        name: d.name,
        shortName: d.shortName,
        groupId: deptGroupById.has(d.groupId) ? d.groupId : activeDeptGroups[0]?.id ?? 'grp-support',
        groupName:
          deptGroupById.get(d.groupId)?.name ??
          d.groupName ??
          activeDeptGroups[0]?.name ??
          'SUPPORT',
      })),
      departmentGroups: activeDeptGroups.map((g) => ({
        id: g.id,
        name: g.name,
        sortOrder: g.sortOrder,
      })),
      projects: permittedProjects.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        site: p.site,
        region: p.region,
      })),
    },
    totalResponses: sliceSuppressed ? null : filtered.length,
    eligibleHeadcount,
    overallParticipationPct,
    overallEngagement,
    positiveSentimentPct,
    openAlertsCount,
    alertsRestricted: !canSeeAlerts,
    overdueActionsCount: actionStatusSummary.overdue,
    sparklines,
    sentimentBreakdown,
    dimensions: sliceSuppressed ? null : computeDimensionsCI(filtered),
    drivers,
    questionDistributions,
    themes,
    hseCrossSiteThemes,
    hseCrossSiteSafetyMetrics,
    heatmap: {
      dimensions: heatmapDimensionsMeta,
      bySite: buildHeatmapRows(siteMetrics, 'site'),
      byDepartment: buildHeatmapRows(departmentMetrics, 'department'),
    },
    trends,
    eligiblePeriodsCount,
    hasEligibleTrend,
    hasEligibleBeforeAfter,
    siteMetrics,
    regionMetrics,
    departmentGroupMetrics,
    departmentMetrics,
    projectMetrics,
    matrixCells,
    rolledUpSummaries,
    suppressionSummary: {
      belowThresholdCount,
      complementaryCount,
      rolledUpCount: rolledUpSummaries.length,
      totalCells: matrixCells.length,
    },
    initiatives: initiativeAnalyses,
    actionStatusSummary,
    scopedAlerts,
    canViewAlertList: canSeeAlerts,
    aiSummary,
    lastRefreshedAt,
  };
}

export function detectShiftAlerts(
  allRecords: SurveyRecord[],
  org: OrgContext,
  accessLevel: AccessLevel,
  scope: AccessScope,
  minGroupSize: number,
  acknowledgedIds: Set<string>,
  actions: HRActionItem[],
): ShiftAlert[] {
  if (!canViewAlerts(accessLevel)) return [];

  const distinctMonths = Array.from(
    new Set(allRecords.map((r) => r.month).filter(Boolean)),
  ).sort();
  if (distinctMonths.length < 2) return [];

  const threshold = Math.max(1, Math.floor(minGroupSize));
  const currentMonth = distinctMonths[distinctMonths.length - 1];
  const baselineMonths = new Set(distinctMonths.slice(0, -1));
  const baselineLabel =
    distinctMonths.length === 2
      ? formatMonthLabel(distinctMonths[0], 'short')
      : `${formatMonthLabel(distinctMonths[0], 'short')}–${formatMonthLabel(distinctMonths[distinctMonths.length - 2], 'short')}`;
  const currentLabel = formatMonthLabel(currentMonth, 'short');
  const alerts: ShiftAlert[] = [];

  const scopes: Array<{
    scopeType: ShiftAlert['scopeType'];
    groupName: string;
    site?: string;
    department?: string;
    region?: Region;
    records: SurveyRecord[];
  }> = [
    ...org.sites.map((s) => ({
      scopeType: 'site' as const,
      groupName: s.name,
      site: s.name,
      region: s.region,
      records: allRecords.filter((r) => r.site === s.name),
    })),
    ...org.departments.map((d) => ({
      scopeType: 'department' as const,
      groupName: d.name,
      department: d.name,
      records: allRecords.filter((r) => r.department === d.name),
    })),
    ...REGIONS.map((reg) => ({
      scopeType: 'region' as const,
      groupName: `${reg} Region`,
      region: reg,
      records: allRecords.filter((r) => r.region === reg),
    })),
  ];

  for (const sc of scopes) {
    if (accessLevel === 'hr_site_partner') {
      if (sc.scopeType !== 'site' || !sc.site || !scope.assignedSites.includes(sc.site)) {
        continue;
      }
    }
    const baseRecs = sc.records.filter((r) => baselineMonths.has(r.month));
    const currRecs = sc.records.filter((r) => r.month === currentMonth);
    if (baseRecs.length < threshold || currRecs.length < threshold) continue;

    for (const dim of ALL_DIMENSIONS) {
      if (
        accessLevel === 'hse_head' &&
        dim !== 'safety' &&
        dim !== 'welfareFacilities' &&
        dim !== 'siteConditions' &&
        sc.department !== 'HSE'
      ) {
        continue;
      }

      const baseVals = baseRecs.map((r) => r.ratings[dim]);
      const currVals = currRecs.map((r) => r.ratings[dim]);
      const test = welchTTest(baseVals, currVals);
      if (test.material) {
        const id = `alert-${sc.scopeType}-${sc.groupName}-${dim}`;
        const linkedAction = actions.find((a) => a.linkedAlertId === id);
        alerts.push({
          id,
          scopeType: sc.scopeType,
          groupName: sc.groupName,
          site: sc.site,
          department: sc.department,
          region: sc.region,
          dimension: dim,
          dimensionLabel: DIMENSION_LABELS[dim],
          baselinePeriod: baselineLabel,
          currentPeriod: currentLabel,
          baselineCI: confidenceInterval95(baseVals),
          currentCI: confidenceInterval95(currVals),
          delta: test.delta,
          tStat: test.tStat,
          df: test.df,
          pValue: test.pValue,
          severity: Math.abs(test.delta) >= 0.5 ? 'critical' : 'warning',
          acknowledged: acknowledgedIds.has(id),
          linkedActionId: linkedAction ? linkedAction.id : null,
        });
      }
    }
  }

  return alerts.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

/**
 * HR Head / Analyst ONLY:
 * Decrypts AES-256-GCM comment text from groups meeting k-anonymity + complementary
 * suppression, and STRIPS site, region, department, project, and submission date!
 */
export function buildValidationSample(
  allRecords: SurveyRecord[],
  org: OrgContext,
  accessLevel: AccessLevel,
  minGroupSize: number,
): { items: ValidationItem[]; accuracyPct: number; validatedCount: number } {
  if (!canViewValidation(accessLevel)) {
    throw new Error(`Access level "${accessLevel}" is forbidden from viewing comment validation samples.`);
  }

  // Free-text comments and excerpts are strictly withheld for any group with < 5 responses,
  // even when the dashboard minimum group size is lowered below 5.
  const threshold = Math.max(COMMENT_MIN_GROUP_SIZE, Math.floor(minGroupSize));
  const deptKeys = org.departments.map((d) => d.name);
  const matrixInput = [];
  for (const deptName of deptKeys) {
    for (const reg of REGIONS) {
      matrixInput.push({
        rowKey: deptName,
        colKey: reg,
        count: allRecords.filter((r) => r.department === deptName && r.region === reg).length,
      });
    }
  }
  const supStatuses = apply2DComplementarySuppression(
    matrixInput,
    deptKeys,
    REGIONS,
    threshold,
  );
  const allowedCells = new Set(
    supStatuses
      .filter((s) => !s.isSuppressed)
      .map((s) => `${s.rowKey}::${s.colKey}`),
  );

  const eligible = allRecords
    .filter(
      (r) =>
        r.encryptedComment &&
        r.aiSentiment &&
        allowedCells.has(`${r.department}::${r.region}`),
    )
    .sort((a, b) => {
      if (a.validatedByHr !== b.validatedByHr) {
        return a.validatedByHr ? -1 : 1;
      }
      return a.id.localeCompare(b.id);
    });

  const validatedAll = eligible.filter(
    (r) => r.validatedByHr && r.humanSentiment !== null,
  );
  const matchedAll = validatedAll.filter(
    (r) => r.humanSentiment === r.aiSentiment,
  ).length;
  const accuracyPct =
    validatedAll.length > 0
      ? Math.round((matchedAll / validatedAll.length) * 1000) / 10
      : 0;

  // Strictly NO site, department, project, region, month, or date exposed!
  const items: ValidationItem[] = eligible.slice(0, 45).map((r) => ({
    id: r.id,
    language: r.language,
    sanitizedComment: decryptComment(r.encryptedComment!),
    translatedComment: r.translatedComment,
    aiSentiment: r.aiSentiment!,
    aiThemes: r.aiThemes,
    humanSentiment: r.humanSentiment,
    humanThemes: r.humanThemes,
    validatedByHr: r.validatedByHr,
    agreement:
      r.validatedByHr && r.humanSentiment
        ? r.humanSentiment === r.aiSentiment
        : null,
  }));

  return {
    items,
    accuracyPct,
    validatedCount: validatedAll.length,
  };
}

export function buildMonthlyReport(
  dashboard: DashboardPayload,
  alerts: ShiftAlert[],
  actions: HRActionItem[],
  aiNarrative: string | null,
): MonthlyReportPayload {
  const topDriver = dashboard.drivers[0];
  const criticalAlerts = alerts.filter((a) => a.delta < 0);
  const positiveInitiatives = dashboard.initiatives.filter(
    (i) => !i.isSuppressed && (i.delta ?? 0) > 0 && i.significant,
  );

  const respCount = dashboard.isSliceSuppressed ? null : dashboard.totalResponses;
  const partPct = dashboard.isSliceSuppressed ? null : dashboard.overallParticipationPct;

  const keyFindings: string[] = [
    dashboard.overallEngagement && respCount !== null && partPct !== null
      ? `Overall engagement averaged ${dashboard.overallEngagement.mean.toFixed(2)} / 5.00 (95% CI: ${dashboard.overallEngagement.lower.toFixed(2)}–${dashboard.overallEngagement.upper.toFixed(2)}) across ${respCount} response(s) (${partPct}% coverage)${respCount > 0 && respCount < SMALL_SAMPLE_THRESHOLD ? ` — ${SMALL_SAMPLE_LABEL}` : ''}.`
      : 'Not enough responses yet: overall slice was withheld until real voluntary submissions reach the minimum privacy threshold and complementary suppression checks.',
    topDriver
      ? `Strongest engagement driver is ${topDriver.label} (Pearson r = ${topDriver.correlation.toFixed(2)}, mean ${topDriver.meanScore.toFixed(2)}).`
      : 'Not enough responses yet to compute driver correlations.',
  ];

  for (const al of criticalAlerts.slice(0, 3)) {
    keyFindings.push(
      `Material downward shift in ${al.groupName} (${al.dimensionLabel}): ${al.delta.toFixed(2)} pts (${al.baselinePeriod} ${al.baselineCI.mean.toFixed(2)} -> ${al.currentPeriod} ${al.currentCI.mean.toFixed(2)}, Welch t = ${al.tStat.toFixed(2)}, p = ${al.pValue.toFixed(4)}).`,
    );
  }

  for (const init of positiveInitiatives.slice(0, 2)) {
    keyFindings.push(
      `Initiative "${init.initiative.title}" delivered a statistically significant lift of +${init.delta?.toFixed(2)} pts in ${DIMENSION_LABELS[init.initiative.targetDimension]} (p = ${init.pValue?.toFixed(4)}).`,
    );
  }

  const limitations: string[] = [
    partPct !== null
      ? `Voluntary response bias: Coverage reached ${partPct}% of eligible workforce within scope.`
      : 'Voluntary response coverage: Not enough responses yet to publish participation percentage without risking small-group disclosure.',
    `Minimum Group Size & Comments: Dashboard threshold is k=${dashboard.minGroupSize} (${dashboard.suppressionSummary.belowThresholdCount} Department×Region cell(s) below k=${dashboard.minGroupSize}, ${dashboard.suppressionSummary.complementaryCount} complementary cell(s) masked, ${dashboard.suppressionSummary.rolledUpCount} rolled up). Groups under ${SMALL_SAMPLE_THRESHOLD} responses are labeled "${SMALL_SAMPLE_LABEL}". Free-text comments are strictly withheld for any group with fewer than ${COMMENT_MIN_GROUP_SIZE} responses.`,
    'Before/after initiative comparisons are grouped by cycle/month and require at least 2 eligible cycles.',
    'Regional-language free-text comments are AES-256-GCM encrypted and blind-audited by HR without site, department, or date metadata. No exact submission times or individual response lists are ever displayed.',
  ];

  const rankedPriorities = [
    ...criticalAlerts.slice(0, 5).map((al, idx) => ({
      rank: idx + 1,
      area: `${al.groupName} — ${al.dimensionLabel}`,
      evidence: `Shift of ${al.delta.toFixed(2)} pts (Welch p = ${al.pValue.toFixed(4)}, n = ${al.currentCI.n})`,
      recommendedAction:
        actions.find((a) => a.linkedAlertId === al.id)?.title ??
        `Deploy targeted site welfare/capacity review in ${al.groupName}.`,
      urgency: (Math.abs(al.delta) >= 0.5 ? 'High' : 'Medium') as 'High' | 'Medium',
    })),
    {
      rank: Math.min(5, criticalAlerts.length) + 1,
      area: 'Cross-Site Multilingual QR Participation',
      evidence: `${dashboard.suppressionSummary.rolledUpCount} small group(s) rolled up below k=${dashboard.minGroupSize}`,
      recommendedAction:
        'Reinforce QR booth outreach & regional voice dictation on shared site tablets.',
      urgency: 'Low' as const,
    },
  ];

  const latestEligiblePeriod = dashboard.availableFilters.periods.find((p) => p.value !== 'All');
  const reportMonthLabel = latestEligiblePeriod
    ? latestEligiblePeriod.label
    : formatMonthLabel(new Date().toISOString().slice(0, 7), 'long');

  return {
    reportMonth: reportMonthLabel,
    generatedAt: new Date().toISOString(),
    scopeSummary: dashboard.scopeSummary,
    minGroupSize: dashboard.minGroupSize,
    totalResponses: respCount,
    participationPct: partPct,
    overallMean: dashboard.overallEngagement?.mean ?? null,
    overallCiLower: dashboard.overallEngagement?.lower ?? null,
    overallCiUpper: dashboard.overallEngagement?.upper ?? null,
    executiveSummary: aiNarrative ?? keyFindings.slice(0, 3).join(' '),
    keyFindings,
    limitations,
    rankedPriorities,
    groupTable: dashboard.siteMetrics,
    departmentGroupTable: dashboard.departmentGroupMetrics,
  };
}

export function buildAnonymisedCsvExport(dashboard: DashboardPayload): string {
  const headers = [
    'Entity_Type',
    'Group_Or_Site',
    'Region_Or_Dept_Group',
    'Headcount',
    'Response_Count',
    'Response_Rate_Pct',
    'Suppression_Or_Rollup',
    'Overall_Engagement_Mean',
    'CI_95_Lower',
    'CI_95_Upper',
    'Safety_Mean',
    'Welfare_Facilities_Mean',
    'Site_Conditions_Mean',
    'Tools_Material_Mean',
    'Wage_Timeliness_Mean',
    'Workload_Mean',
  ];

  const formatMetricRow = (
    entityType: string,
    label: string,
    parentLabel: string,
    cell: SuppressedGroupMetric,
  ): string[] => {
    if (dashboard.isSliceSuppressed || cell.isSuppressed) {
      const reason =
        cell.suppressionReason === 'complementary'
          ? 'Not enough responses yet (Complementary suppression)'
          : `Not enough responses yet (<${dashboard.minGroupSize}, rolled up to ${cell.rolledUpTo ?? parentLabel})`;
      return [
        entityType,
        label,
        parentLabel,
        String(cell.headcount),
        reason,
        reason,
        reason,
        reason,
        reason,
        reason,
        reason,
        reason,
        reason,
        reason,
        reason,
        reason,
      ];
    }
    return [
      entityType,
      label,
      parentLabel,
      String(cell.headcount),
      String(cell.responseCount ?? 'Not enough responses yet'),
      String(cell.responseRate ?? 'Not enough responses yet'),
      cell.isRollupBucket
        ? 'Combined Small-Dept Rollup'
        : cell.responseCount !== null && cell.responseCount > 0 && cell.responseCount < SMALL_SAMPLE_THRESHOLD
        ? SMALL_SAMPLE_LABEL
        : 'Published',
      String(cell.overallEngagement?.mean ?? ''),
      String(cell.overallEngagement?.lower ?? ''),
      String(cell.overallEngagement?.upper ?? ''),
      String(cell.dimensions?.safety.mean ?? ''),
      String(cell.dimensions?.welfareFacilities.mean ?? ''),
      String(cell.dimensions?.siteConditions.mean ?? ''),
      String(cell.dimensions?.toolsMaterialAvailability.mean ?? ''),
      String(cell.dimensions?.wagePaymentTimeliness.mean ?? ''),
      String(cell.dimensions?.workload.mean ?? ''),
    ];
  };

  const siteRows = dashboard.siteMetrics.map((cell) =>
    formatMetricRow('Site', cell.site ?? cell.key, cell.region ?? '', cell),
  );
  const deptGroupRows = (dashboard.departmentGroupMetrics ?? []).map((cell) =>
    formatMetricRow('Department_Group', cell.groupName ?? cell.key, 'Company Rollup', cell),
  );
  const deptRows = dashboard.departmentMetrics
    .filter((cell) => cell.isRollupBucket || (cell.responseCount ?? 0) > 0 || cell.suppressionReason === 'complementary')
    .map((cell) =>
      formatMetricRow(
        cell.isRollupBucket ? 'Department_Small_Rollup' : 'Department',
        cell.department ?? cell.key,
        cell.groupName ?? '',
        cell,
      ),
    );

  const escapeCsv = (val: string) =>
    val.includes(',') || val.includes('"') ? `"${val.replace(/"/g, '""')}"` : val;

  return [headers, ...siteRows, ...deptGroupRows, ...deptRows]
    .map((line) => line.map(escapeCsv).join(','))
    .join('\n');
}

export function buildSuccessMetrics(
  allRecords: SurveyRecord[],
  dashboard: DashboardPayload,
  validation: { accuracyPct: number; validatedCount: number },
  actions: HRActionItem[],
  pilotFeedback: PilotFeedbackRecord[],
): SuccessMetrics {
  const completedActions = actions.filter((a) => a.status === 'Completed').length;
  const totalRedactions = allRecords.reduce((s, r) => s + r.redactionsApplied, 0);
  const trustAvg =
    pilotFeedback.length > 0
      ? Math.round(
          (pilotFeedback.reduce((s, p) => s + p.trustScore, 0) /
            pilotFeedback.length) *
            100,
        ) / 100
      : null;

  return {
    participationRatePct: dashboard.overallParticipationPct,
    targetParticipationPct: 65,
    classificationAccuracyPct: validation.validatedCount > 0 ? validation.accuracyPct : null,
    validatedSampleCount: validation.validatedCount,
    timeToInsightMinutes: null,
    actionsCompletedCount: completedActions,
    actionsTotalCount: actions.length,
    employeeTrustScore: trustAvg,
    confidentialityCompliancePct: 100,
    piiRedactionsCount: totalRedactions,
    suppressedCellsCount:
      dashboard.suppressionSummary.belowThresholdCount +
      dashboard.suppressionSummary.complementaryCount,
    rolledUpGroupsCount: dashboard.suppressionSummary.rolledUpCount,
  };
}
