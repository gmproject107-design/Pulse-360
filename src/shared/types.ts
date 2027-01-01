export type AccessLevel =
  | 'employee_worker'
  | 'site_manager'
  | 'dept_manager'
  | 'project_manager'
  | 'regional_manager'
  | 'cxo_director'
  | 'hse_head'
  | 'hr_site_partner'
  | 'hr_analyst'
  | 'admin'
  | 'auditor'
  | 'super_admin';

export interface AdminRights {
  manageUsers: boolean;
  resetPasswordsAndMfa: boolean;
  assignAccessAndScope: boolean;
  manageOrgStructure: boolean;
  manageSurveySettings: boolean;
  raiseMinGroupSize: boolean;
  viewAuditLogs: boolean;
}

export interface MfaPolicy {
  superAdmin: boolean;
  otherAdmins: boolean;
  hr: boolean;
  leadership: boolean;
  auditor: boolean;
}

export type ScreenId =
  | 'survey'
  | 'dashboard'
  | 'alerts'
  | 'validation'
  | 'actions'
  | 'reports'
  | 'governance'
  | 'access_matrix'
  | 'admin'
  | 'security'
  | 'auditor';

export type Region = 'West' | 'North' | 'East' | 'South' | 'North-East';

export type Department =
  | 'Business Development & Marketing'
  | 'Tendering & Estimation'
  | 'Contracts & Legal'
  | 'Engineering & Design (Civil, Structural, Mechanical, Electrical, Instrumentation, Piping, Process, Architecture)'
  | 'BIM'
  | 'Planning & Project Controls'
  | 'Procurement'
  | 'Stores & Warehouse'
  | 'Logistics'
  | 'Construction/Execution'
  | 'QA/QC'
  | 'HSE'
  | 'Plant & Machinery'
  | 'Testing & Commissioning'
  | 'Operations & Maintenance'
  | 'Project Management'
  | 'Quantity Surveying & Billing'
  | 'Finance & Accounts'
  | 'HR'
  | 'Administration'
  | 'IT'
  | 'Land & Liaison'
  | 'Corporate Communications'
  | 'Internal Audit & Compliance'
  | 'Sustainability';

export type SiteName =
  | 'Mumbai Head Office'
  | 'Navi Mumbai'
  | 'Pune'
  | 'Ahmedabad'
  | 'Delhi NCR'
  | 'Jaipur'
  | 'Lucknow'
  | 'Kolkata'
  | 'Bhubaneswar'
  | 'Visakhapatnam'
  | 'Hyderabad'
  | 'Bengaluru'
  | 'Chennai'
  | 'Kochi'
  | 'Guwahati';

export type JobRole =
  | 'CMD/CEO'
  | 'Directors'
  | 'VP'
  | 'General Manager'
  | 'Department Head'
  | 'Project Director'
  | 'Project Manager'
  | 'Regional Manager'
  | 'Site/Construction Manager'
  | 'Deputy Manager'
  | 'Assistant Manager'
  | 'Senior Engineer'
  | 'Engineer'
  | 'Junior Engineer'
  | 'GET'
  | 'Supervisor'
  | 'Foreman'
  | 'Surveyor'
  | 'Draughtsman'
  | 'Safety Officer'
  | 'Officer'
  | 'Executive'
  | 'Technician'
  | 'Operator'
  | 'Skilled Worker'
  | 'Unskilled Worker'
  | 'Subcontractor Staff'
  | 'Intern'
  | 'IT Admin';

export type StaffCategory =
  | 'Permanent Staff'
  | 'GET / Trainee / Intern'
  | 'Fixed-Term Contract'
  | 'Skilled / Unskilled Worker'
  | 'Subcontractor Staff';

export type SupportedLanguage =
  | 'en'
  | 'hi'
  | 'mr'
  | 'gu'
  | 'ta'
  | 'te'
  | 'kn'
  | 'ml'
  | 'bn'
  | 'or';

export type Cadence = 'weekly' | 'monthly';

export type SentimentLabel = 'positive' | 'neutral' | 'negative';

export type DimensionKey =
  | 'workload'
  | 'leadershipCommunication'
  | 'organisationalChange'
  | 'recognition'
  | 'siteConditions'
  | 'safety'
  | 'welfareFacilities'
  | 'toolsMaterialAvailability'
  | 'wagePaymentTimeliness'
  | 'careerGrowth'
  | 'overallEngagement';

export interface SurveyRatings {
  workload: number;
  leadershipCommunication: number;
  organisationalChange: number;
  recognition: number;
  siteConditions: number;
  safety: number;
  welfareFacilities: number;
  toolsMaterialAvailability: number;
  wagePaymentTimeliness: number;
  careerGrowth: number;
  overallEngagement: number;
}

export interface SiteConfig {
  id: string;
  name: SiteName | string;
  region: Region;
  headcount: number;
  isPilot: boolean;
  active: boolean;
}

export interface DepartmentGroupConfig {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

export interface DepartmentConfig {
  id: string;
  name: Department | string;
  shortName: string;
  groupId: string;
  groupName: string;
  headcount: number;
  active: boolean;
  mergedIntoId?: string | null;
  mergedIntoName?: string | null;
}

export interface DepartmentChangeRequest {
  id: string;
  requestedName: string;
  groupId: string;
  groupName: string;
  sourceContext: 'survey' | 'user_form';
  notes: string;
  status: 'pending' | 'approved' | 'rejected';
  resolvedDepartmentName?: string | null;
  reviewerNote?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
}

export interface ProjectConfig {
  id: string;
  code: string;
  name: string;
  site: SiteName | string;
  region: Region;
  headcount: number;
  isPilot: boolean;
  active: boolean;
}

export interface JobRoleConfig {
  id: string;
  name: string;
  active: boolean;
}

export interface SurveyQuestionConfig {
  id: DimensionKey;
  label: string;
  prompt: string;
  active: boolean;
}

export interface SurveyCycleConfig {
  id: string;
  name: string;
  cadence: Cadence;
  startDate: string;
  endDate: string;
  active: boolean;
}

export interface ReminderConfig {
  enabled: boolean;
  cadence: Cadence;
  scheduleLabel: string;
  channelNotice: string;
  messageTemplate: string;
}

export interface AccessScope {
  assignedSites: string[];
  assignedDepartments: string[];
  assignedProjects: string[];
  assignedRegions: Region[];
}

export interface UserDirectoryItem {
  uid: string;
  employeeCode: string;
  displayLabel: string;
  department: string;
  site: string;
  jobRole: string;
  accessLevel: AccessLevel;
  scope: AccessScope;
  adminRights: AdminRights | null;
  active: boolean;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  lockedUntil: number | null;
  failedLoginAttempts: number;
  passwordInitialized: boolean;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface UserSessionProfile {
  uid: string;
  employeeCode: string;
  displayLabel: string;
  department: string;
  site: string;
  jobRole: JobRole | string;
  accessLevel: AccessLevel;
  scope: AccessScope;
  adminRights: AdminRights | null;
  authMethod: 'firebase_employee_id' | 'server_scrypt';
  mfaVerified: boolean;
  totpVerified: boolean;
  allowedScreens: ScreenId[];
  canViewCommentsValidation: boolean;
  canViewAggregates: boolean;
  isHseThemeScoped: boolean;
  sharedDeviceMode: boolean;
}

export interface EncryptedCommentPayload {
  alg: 'aes-256-gcm';
  iv: string;
  authTag: string;
  ciphertext: string;
}

export interface SurveyRecord {
  id: string;
  month: string; // YYYY-MM
  submittedAt: string; // ISO date
  cadence: Cadence;
  site: string;
  region: Region;
  department: string;
  projectId: string;
  projectName: string;
  staffCategory: StaffCategory;
  language: SupportedLanguage;
  ratings: SurveyRatings;
  encryptedComment: EncryptedCommentPayload | null;
  translatedComment: string | null;
  redactionsApplied: number;
  aiSentiment: SentimentLabel | null;
  aiThemes: string[];
  humanSentiment: SentimentLabel | null;
  humanThemes: string[] | null;
  validatedByHr: boolean;
  isSynthetic: boolean;
  isPilotCohort: boolean;
}

export interface ConfidenceInterval {
  mean: number;
  lower: number;
  upper: number;
  sd: number;
  se: number;
  n: number;
}

export type SuppressionReason =
  | 'below_threshold'
  | 'complementary'
  | 'rolled_up'
  | null;

export interface SuppressedGroupMetric {
  key: string;
  site?: string;
  region?: Region;
  department?: string;
  groupId?: string;
  groupName?: string;
  isRollupBucket?: boolean;
  projectId?: string;
  rolledUpTo?: string | null;
  headcount: number;
  responseCount: number | null;
  responseRate: number | null;
  isSuppressed: boolean;
  suppressionReason: SuppressionReason;
  isSmallSample?: boolean;
  overallEngagement: ConfidenceInterval | null;
  dimensions: Record<DimensionKey, ConfidenceInterval> | null;
  sentimentBreakdown: {
    positive: number;
    neutral: number;
    negative: number;
  } | null;
}

export interface TrendPoint {
  period: string;
  label: string;
  responseCount: number | null;
  isSuppressed: boolean;
  isSmallSample?: boolean;
  overallEngagement: ConfidenceInterval | null;
  workload: ConfidenceInterval | null;
  safety: ConfidenceInterval | null;
  welfareFacilities: ConfidenceInterval | null;
  positiveShare: number | null;
}

export interface DriverCorrelation {
  dimension: DimensionKey;
  label: string;
  correlation: number;
  meanScore: number;
  ciLower: number;
  ciUpper: number;
}

export interface ThemeAggregate {
  theme: string;
  count: number;
  positive: number;
  neutral: number;
  negative: number;
  sharePct: number;
  isSafetyOrWelfare: boolean;
}

export interface HRInitiative {
  id: string;
  title: string;
  category: 'HR Initiative' | 'Org Event';
  department: string | 'All Departments';
  site: string | 'All Sites';
  region: Region | 'All Regions';
  launchDate: string;
  launchMonth: string;
  description: string;
  targetDimension: DimensionKey;
}

export interface InitiativeImpactAnalysis {
  initiative: HRInitiative;
  isSuppressed: boolean;
  suppressionReason: SuppressionReason;
  before: ConfidenceInterval | null;
  after: ConfidenceInterval | null;
  delta: number | null;
  tStat: number | null;
  df: number | null;
  pValue: number | null;
  significant: boolean;
}

export interface ShiftAlert {
  id: string;
  scopeType: 'site' | 'department' | 'region' | 'project';
  groupName: string;
  site?: string;
  department?: string;
  region?: Region;
  dimension: DimensionKey;
  dimensionLabel: string;
  baselinePeriod: string;
  currentPeriod: string;
  baselineCI: ConfidenceInterval;
  currentCI: ConfidenceInterval;
  delta: number;
  tStat: number;
  df: number;
  pValue: number;
  severity: 'critical' | 'warning';
  acknowledged: boolean;
  linkedActionId: string | null;
}

/**
 * Strictly anonymised HR validation item:
 * MUST NEVER contain site, region, department, project, month, or timestamp.
 */
export interface ValidationItem {
  id: string;
  language: SupportedLanguage;
  sanitizedComment: string;
  translatedComment: string | null;
  aiSentiment: SentimentLabel;
  aiThemes: string[];
  humanSentiment: SentimentLabel | null;
  humanThemes: string[] | null;
  validatedByHr: boolean;
  agreement: boolean | null;
}

export interface HRActionItem {
  id: string;
  title: string;
  priority: 'High' | 'Medium' | 'Low';
  owner: string;
  dueDate: string;
  status: 'Open' | 'In Progress' | 'Completed' | 'Deferred';
  linkedEvidence: string;
  linkedAlertId: string | null;
  department: string | 'Cross-Company';
  site: string | 'All Sites';
  region: Region | 'All Regions';
  projectId: string | 'All Projects';
  createdAt: string;
  updatedAt: string;
}

export interface PilotFeedbackRecord {
  id: string;
  submittedAt: string;
  cohortSite: string;
  trustScore: number;
  usabilityScore: number;
  clarityOfConsent: number;
  languageEaseScore: number;
  wouldRecommend: boolean;
  sanitizedNote: string | null;
}

export interface ScheduledRefreshState {
  enabled: boolean;
  intervalLabel: 'Hourly' | 'Daily' | 'Weekly';
  intervalMs: number;
  lastRefreshAt: string;
  nextRefreshAt: string;
  lastRunDurationMs: number;
  recordsProcessed: number;
}

export interface SuccessMetrics {
  participationRatePct: number | null;
  targetParticipationPct: number;
  classificationAccuracyPct: number | null;
  validatedSampleCount: number;
  timeToInsightMinutes: number | null;
  actionsCompletedCount: number;
  actionsTotalCount: number;
  employeeTrustScore: number | null;
  confidentialityCompliancePct: number;
  piiRedactionsCount: number;
  suppressedCellsCount: number;
  rolledUpGroupsCount: number;
}

export type DashboardPeriod = 'All' | string;

export interface QuestionDistribution {
  dimension: DimensionKey;
  label: string;
  shortLabel: string;
  n: number;
  mean: number;
  counts: [number, number, number, number, number];
  pcts: [number, number, number, number, number];
}

export interface HeatmapCell {
  dimension: DimensionKey;
  dimensionLabel: string;
  isSuppressed: boolean;
  suppressionReason: SuppressionReason;
  mean: number | null;
  n: number | null;
}

export interface HeatmapRow {
  key: string;
  label: string;
  region?: Region;
  groupId?: string;
  groupName?: string;
  isRollupBucket?: boolean;
  headcount: number;
  responseCount: number | null;
  isSuppressed: boolean;
  suppressionReason: SuppressionReason;
  isSmallSample?: boolean;
  rolledUpTo?: string | null;
  cells: HeatmapCell[];
}

export interface DashboardActionSummary {
  total: number;
  open: number;
  inProgress: number;
  completed: number;
  deferred: number;
  overdue: number;
}

export interface DashboardSparklines {
  months: string[];
  engagement: Array<number | null>;
  participationPct: Array<number | null>;
  positivePct: Array<number | null>;
  openAlerts: Array<number | null>;
  overdueActions: Array<number | null>;
}

export interface DashboardPayload {
  accessLevel: AccessLevel;
  scopeSummary: string;
  minGroupSize: number;
  commentMinGroupSize?: number;
  smallSampleThreshold?: number;
  isSmallSample?: boolean;
  smallSampleNotice?: string | null;
  isSliceSuppressed: boolean;
  sliceSuppressionReason: SuppressionReason;
  appliedFilters: {
    period: DashboardPeriod;
    region: Region | 'All';
    site: string;
    department: string;
    projectId: string;
    cadence: Cadence | 'All';
  };
  availableFilters: {
    periods: Array<{ value: DashboardPeriod; label: string }>;
    regions: Region[];
    sites: Array<{ id: string; name: string; region: Region }>;
    departments: Array<{ id: string; name: string; shortName: string; groupId?: string; groupName?: string }>;
    departmentGroups?: Array<{ id: string; name: string; sortOrder: number }>;
    projects: Array<{ id: string; code: string; name: string; site: string; region: Region }>;
  };
  totalResponses: number | null;
  eligibleHeadcount: number;
  overallParticipationPct: number | null;
  overallEngagement: ConfidenceInterval | null;
  positiveSentimentPct: number | null;
  openAlertsCount: number | null;
  alertsRestricted: boolean;
  overdueActionsCount: number;
  sparklines: DashboardSparklines;
  sentimentBreakdown: {
    positive: number;
    neutral: number;
    negative: number;
    totalLabeled: number;
  } | null;
  dimensions: Record<DimensionKey, ConfidenceInterval> | null;
  drivers: DriverCorrelation[];
  questionDistributions: QuestionDistribution[];
  themes: ThemeAggregate[];
  hseCrossSiteThemes: ThemeAggregate[];
  hseCrossSiteSafetyMetrics: SuppressedGroupMetric[];
  heatmap: {
    dimensions: Array<{ key: DimensionKey; label: string; shortLabel: string }>;
    bySite: HeatmapRow[];
    byDepartment: HeatmapRow[];
  };
  trends: TrendPoint[];
  eligiblePeriodsCount: number;
  hasEligibleTrend: boolean;
  hasEligibleBeforeAfter: boolean;
  siteMetrics: SuppressedGroupMetric[];
  regionMetrics: SuppressedGroupMetric[];
  departmentGroupMetrics: SuppressedGroupMetric[];
  departmentMetrics: SuppressedGroupMetric[];
  projectMetrics: SuppressedGroupMetric[];
  matrixCells: SuppressedGroupMetric[];
  rolledUpSummaries: Array<{
    originalGroup: string;
    originalCount: number;
    rolledUpTo: string;
    rolledUpType: 'Department' | 'Region';
  }>;
  suppressionSummary: {
    belowThresholdCount: number;
    complementaryCount: number;
    rolledUpCount: number;
    totalCells: number;
  };
  initiatives: InitiativeImpactAnalysis[];
  actionStatusSummary: DashboardActionSummary;
  scopedAlerts: ShiftAlert[];
  canViewAlertList: boolean;
  aiSummary: string | null;
  lastRefreshedAt: string;
}

export interface MonthlyReportPayload {
  reportMonth: string;
  generatedAt: string;
  scopeSummary: string;
  minGroupSize: number;
  totalResponses: number | null;
  participationPct: number | null;
  overallMean: number | null;
  overallCiLower: number | null;
  overallCiUpper: number | null;
  executiveSummary: string;
  keyFindings: string[];
  limitations: string[];
  rankedPriorities: Array<{
    rank: number;
    area: string;
    evidence: string;
    recommendedAction: string;
    urgency: 'High' | 'Medium' | 'Low';
  }>;
  groupTable: SuppressedGroupMetric[];
  departmentGroupTable?: SuppressedGroupMetric[];
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorUid: string;
  actorAccessLevel: AccessLevel;
  action: string;
  resourceType: string;
  scopeSummary: string;
  allowed: boolean;
  reason?: string;
}

export interface AccessMatrixRow {
  accessLevel: AccessLevel;
  label: string;
  submitSurvey: boolean;
  readPrivacyGuide: boolean;
  viewOwnSiteAggregates: boolean;
  viewOwnDeptAggregates: boolean;
  viewOwnProjectAggregates: boolean;
  viewOwnRegionAggregates: boolean;
  viewCompanyAggregates: boolean;
  viewHseSafetyWelfareCrossSite: boolean;
  viewAlerts: boolean;
  validateAiCommentsNoMetadata: boolean;
  manageActions: boolean;
  exportReports: boolean;
  manageOrgUsersSettings: boolean;
  viewAuditGovernanceLogs: boolean;
  viewRawCommentsWithMetadata: boolean;
  mfaRequired: boolean;
}

export interface UrgentSafetyEscalation {
  id: string;
  category: 'Imminent Site Hazard' | 'Harassment / POSH' | 'Wage Non-Payment Crisis' | 'Welfare Emergency';
  site: string;
  routingChannel: string;
  referenceCode: string;
  submittedAt: string;
}
