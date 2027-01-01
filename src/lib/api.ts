import type {
  AccessLevel,
  AccessMatrixRow,
  AccessScope,
  AdminRights,
  AuditLogEntry,
  Cadence,
  DashboardPayload,
  DashboardPeriod,
  DepartmentChangeRequest,
  DepartmentConfig,
  DepartmentGroupConfig,
  DimensionKey,
  HRActionItem,
  HRInitiative,
  JobRoleConfig,
  MfaPolicy,
  MonthlyReportPayload,
  PilotFeedbackRecord,
  ProjectConfig,
  Region,
  ReminderConfig,
  ScheduledRefreshState,
  SentimentLabel,
  ShiftAlert,
  SiteConfig,
  StaffCategory,
  SuccessMetrics,
  SupportedLanguage,
  SurveyCycleConfig,
  SurveyQuestionConfig,
  SurveyRatings,
  UrgentSafetyEscalation,
  UserDirectoryItem,
  UserSessionProfile,
  ValidationItem,
} from '../shared/types';

export interface PublicOrgPayload {
  superAdminInitialized: boolean;
  departmentGroups: DepartmentGroupConfig[];
  departments: DepartmentConfig[];
  sites: SiteConfig[];
  projects: ProjectConfig[];
  regions: Region[];
  jobRoles: string[];
  staffCategories: StaffCategory[];
  languages: Array<{
    code: SupportedLanguage;
    name: string;
    nativeName: string;
    speechLocale: string;
  }>;
  surveyQuestions: SurveyQuestionConfig[];
  surveyCycles: SurveyCycleConfig[];
  reminderConfig: ReminderConfig;
  pilotSites: string[];
  accessMatrix: AccessMatrixRow[];
  minGroupSizeFloor: number;
  sessionTimeoutMinutes: number;
  sharedDeviceTimeoutSeconds: number;
}

export type AuthStepResponse =
  | {
      status: 'authenticated';
      token: string;
      profile: UserSessionProfile;
      internalAuthEmail?: string;
      sessionTimeoutMinutes: number;
      sharedDeviceTimeoutSeconds: number;
    }
  | {
      status: 'password_change_required';
      challengeToken: string;
      employeeCode: string;
      accessLevel: AccessLevel;
      minPasswordLength: number;
      requiresTotp: boolean;
    }
  | {
      status: 'totp_setup_required';
      challengeToken: string;
      employeeCode: string;
      internalAuthEmail?: string;
      secret: string;
      otpauthUri: string;
    }
  | {
      status: 'totp_required';
      challengeToken: string;
      employeeCode: string;
      internalAuthEmail?: string;
    };

let activeToken: string | null = null;
let mfaHeaderVerified = false;

export function setApiToken(token: string | null, mfaVerified = false) {
  activeToken = token;
  mfaHeaderVerified = mfaVerified;
}

export function getApiToken(): string | null {
  return activeToken;
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (activeToken) {
    headers.Authorization = `Bearer ${activeToken}`;
  }
  if (mfaHeaderVerified) {
    headers['x-pulse360-totp-verified'] = 'true';
  }
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err.error) message = err.error;
    } catch {
      // keep fallback
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export async function fetchPublicOrg(): Promise<PublicOrgPayload> {
  return apiFetch<PublicOrgPayload>('/api/org/public');
}

export async function setupInitialSuperAdmin(params: {
  employeeCode: string;
  displayLabel: string;
  department?: string;
  site?: string;
  jobRole: string;
  password: string;
  sharedDeviceMode?: boolean;
}) {
  return apiFetch<AuthStepResponse>(
    '/api/setup/super-admin',
    {
      method: 'POST',
      body: JSON.stringify(params),
    },
  );
}

export async function submitDepartmentRequest(payload: {
  requestedName: string;
  groupId: string;
  sourceContext: 'survey' | 'user_form';
  notes?: string;
}) {
  return apiFetch<{ request: DepartmentChangeRequest; duplicate?: boolean }>(
    '/api/department-requests',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export async function loginWithEmployeeCode(params: {
  employeeCode: string;
  password: string;
  sharedDeviceMode?: boolean;
}): Promise<AuthStepResponse> {
  const res = await apiFetch<AuthStepResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  if (res.status === 'authenticated') {
    setApiToken(res.token, res.profile.totpVerified);
  }
  return res;
}

export async function changeFirstLoginPassword(params: {
  challengeToken: string;
  newPassword: string;
}): Promise<AuthStepResponse> {
  const res = await apiFetch<AuthStepResponse>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  if (res.status === 'authenticated') {
    setApiToken(res.token, res.profile.totpVerified);
  }
  return res;
}

export async function verifyTotpChallenge(params: {
  challengeToken: string;
  code: string;
}): Promise<Extract<AuthStepResponse, { status: 'authenticated' }>> {
  const res = await apiFetch<Extract<AuthStepResponse, { status: 'authenticated' }>>(
    '/api/auth/totp-verify',
    {
      method: 'POST',
      body: JSON.stringify(params),
    },
  );
  setApiToken(res.token, res.profile.totpVerified);
  return res;
}

export async function logoutSession(reason?: string) {
  try {
    if (activeToken) {
      await apiFetch('/api/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
    }
  } catch {
    // Best-effort audit logging on logout
  } finally {
    setApiToken(null, false);
  }
}

export async function fetchCurrentUserProfile(cadence: Cadence = 'monthly') {
  return apiFetch<{
    profile: UserSessionProfile;
    alreadySubmittedCurrentPeriod: boolean;
    sessionTimeoutMinutes: number;
    sharedDeviceTimeoutSeconds: number;
  }>(`/api/auth/me?cadence=${cadence}`);
}

export async function submitSurvey(payload: {
  consentAccepted: boolean;
  site: string;
  department: string;
  projectId: string;
  staffCategory: StaffCategory;
  language: SupportedLanguage;
  cadence: Cadence;
  ratings: SurveyRatings;
  comment: string;
}) {
  return apiFetch<{
    accepted: boolean;
    receiptHash: string;
    periodKey: string;
    redactionsApplied: number;
    redactedTypes: string[];
    encryptedAtRestAlg: string | null;
    aiStatus: 'labeled' | 'none' | 'pending_gemini';
    aiSentiment: SentimentLabel | null;
    aiThemes: string[];
    translatedComment: string | null;
    aiNotice: string | null;
  }>('/api/survey', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function submitUrgentEscalation(payload: {
  category: UrgentSafetyEscalation['category'];
  site: string;
}): Promise<UrgentSafetyEscalation> {
  return apiFetch<UrgentSafetyEscalation>('/api/urgent-escalation', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchDashboard(params: {
  period?: DashboardPeriod;
  site?: string;
  region?: Region | 'All';
  department?: string;
  projectId?: string;
  cadence?: Cadence | 'All';
  minGroupSize?: number;
}): Promise<DashboardPayload> {
  const q = new URLSearchParams();
  if (params.period && params.period !== 'All') q.set('period', params.period);
  if (params.site && params.site !== 'All') q.set('site', params.site);
  if (params.region && params.region !== 'All') q.set('region', params.region);
  if (params.department && params.department !== 'All') q.set('department', params.department);
  if (params.projectId && params.projectId !== 'All') q.set('projectId', params.projectId);
  if (params.cadence && params.cadence !== 'All') q.set('cadence', params.cadence);
  if (params.minGroupSize) q.set('minGroupSize', String(params.minGroupSize));
  return apiFetch<DashboardPayload>(`/api/dashboard?${q.toString()}`);
}

export function buildDashboardCsvUrl(params: {
  period?: DashboardPeriod;
  site?: string;
  region?: Region | 'All';
  department?: string;
  projectId?: string;
  cadence?: Cadence | 'All';
  minGroupSize?: number;
}): string {
  const q = new URLSearchParams();
  if (params.period && params.period !== 'All') q.set('period', params.period);
  if (params.site && params.site !== 'All') q.set('site', params.site);
  if (params.region && params.region !== 'All') q.set('region', params.region);
  if (params.department && params.department !== 'All') q.set('department', params.department);
  if (params.projectId && params.projectId !== 'All') q.set('projectId', params.projectId);
  if (params.cadence && params.cadence !== 'All') q.set('cadence', params.cadence);
  if (params.minGroupSize) q.set('minGroupSize', String(params.minGroupSize));
  return `/api/exports/csv?${q.toString()}`;
}

export async function generateAiExecutiveSummary(params: {
  period?: DashboardPeriod;
  site?: string;
  region?: Region | 'All';
  department?: string;
  projectId?: string;
  cadence?: Cadence | 'All';
  minGroupSize?: number;
}) {
  return apiFetch<{ summary: string }>('/api/dashboard/ai-summary', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function fetchAlerts(minGroupSize: number) {
  return apiFetch<{ minGroupSize: number; alerts: ShiftAlert[] }>(
    `/api/alerts?minGroupSize=${minGroupSize}`,
  );
}

export async function toggleAcknowledgeAlert(id: string) {
  return apiFetch<{ id: string; acknowledged: boolean }>(
    `/api/alerts/${encodeURIComponent(id)}/acknowledge`,
    { method: 'POST' },
  );
}

export async function fetchValidationSample(minGroupSize: number) {
  return apiFetch<{
    minGroupSize: number;
    items: ValidationItem[];
    accuracyPct: number;
    validatedCount: number;
  }>(`/api/validation?minGroupSize=${minGroupSize}`);
}

export async function submitHumanValidation(
  id: string,
  humanSentiment: SentimentLabel,
  humanThemes: string[],
  minGroupSize: number,
) {
  return apiFetch<{
    items: ValidationItem[];
    accuracyPct: number;
    validatedCount: number;
  }>(`/api/validation/${encodeURIComponent(id)}?minGroupSize=${minGroupSize}`, {
    method: 'POST',
    body: JSON.stringify({ humanSentiment, humanThemes }),
  });
}

export async function runBatchGeminiClassification(id?: string) {
  return apiFetch<{ classifiedCount: number; message?: string }>(
    '/api/validation/classify',
    {
      method: 'POST',
      body: JSON.stringify({ id }),
    },
  );
}

export async function fetchActions() {
  return apiFetch<{ actions: HRActionItem[] }>('/api/actions');
}

export async function createAction(payload: {
  title: string;
  priority: 'High' | 'Medium' | 'Low';
  owner: string;
  dueDate: string;
  linkedEvidence: string;
  linkedAlertId?: string | null;
  department: string;
  site: string;
  region: Region | 'All Regions';
  projectId: string;
}) {
  return apiFetch<{ action: HRActionItem }>('/api/actions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAction(
  id: string,
  patch: Partial<Pick<HRActionItem, 'status' | 'priority' | 'owner' | 'dueDate'>>,
) {
  return apiFetch<{ action: HRActionItem }>(
    `/api/actions/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
}

export async function fetchMonthlyReport(minGroupSize: number) {
  return apiFetch<MonthlyReportPayload>(
    `/api/reports/monthly?minGroupSize=${minGroupSize}`,
  );
}

export async function logReportExportAudit(format: string) {
  return apiFetch('/api/reports/export-audit', {
    method: 'POST',
    body: JSON.stringify({ format }),
  });
}

export async function downloadProtectedFile(url: string, filename: string) {
  const headers: Record<string, string> = {};
  if (activeToken) headers.Authorization = `Bearer ${activeToken}`;
  if (mfaHeaderVerified) headers['x-pulse360-totp-verified'] = 'true';
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`Export failed (${res.status})`);
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objUrl);
}

export async function fetchGovernanceData(minGroupSize: number) {
  return apiFetch<{
    minGroupSize: number;
    successMetrics: SuccessMetrics | null;
    pilotSummary: {
      cohortSites: string[];
      responsesCount: number;
      avgTrustScore: number | null;
      avgUsabilityScore: number | null;
      avgConsentClarity: number | null;
      avgLanguageEase: number | null;
      recommendRatePct: number | null;
      feedbackEntries: PilotFeedbackRecord[];
    };
    refreshState: ScheduledRefreshState;
  }>(`/api/governance?minGroupSize=${minGroupSize}`);
}

export async function submitPilotFeedback(payload: {
  cohortSite: string;
  trustScore: number;
  usabilityScore: number;
  clarityOfConsent: number;
  languageEaseScore: number;
  wouldRecommend: boolean;
  note: string;
}) {
  return apiFetch<{ entry: PilotFeedbackRecord }>('/api/pilot-feedback', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateRefreshConfig(payload: {
  enabled?: boolean;
  intervalLabel?: 'Hourly' | 'Daily' | 'Weekly';
}) {
  return apiFetch<{ refreshState: ScheduledRefreshState }>('/api/refresh/config', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function triggerRefreshNow() {
  return apiFetch<{ refreshState: ScheduledRefreshState }>('/api/refresh/run', {
    method: 'POST',
  });
}

// Admin & Super Admin APIs (Zero response content)
export interface AdminOverviewPayload {
  departmentGroups: DepartmentGroupConfig[];
  departments: DepartmentConfig[];
  departmentRequests: DepartmentChangeRequest[];
  sites: SiteConfig[];
  projects: ProjectConfig[];
  initiatives: HRInitiative[];
  jobRoles: JobRoleConfig[];
  surveyQuestions: SurveyQuestionConfig[];
  surveyCycles: SurveyCycleConfig[];
  enabledLanguages: SupportedLanguage[];
  allLanguages: PublicOrgPayload['languages'];
  reminderConfig: ReminderConfig;
  users: UserDirectoryItem[];
  settings: {
    minGroupSizeFloor: number;
    sessionTimeoutMinutes: number;
    sharedDeviceTimeoutSeconds: number;
  };
  mfaPolicy: MfaPolicy;
  refreshState: ScheduledRefreshState;
}

export async function fetchAdminOverview() {
  return apiFetch<AdminOverviewPayload>('/api/admin/overview');
}

export async function adminCreateUser(payload: {
  employeeCode: string;
  displayLabel: string;
  department: string;
  site: string;
  jobRole: string;
  accessLevel: AccessLevel;
  temporaryPassword: string;
  scope: AccessScope;
  adminRights?: AdminRights;
}) {
  return apiFetch<{ user: UserDirectoryItem }>('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminBulkUploadUsersCsv(csvText: string) {
  return apiFetch<{
    createdCount: number;
    errors: Array<{ row: number; employeeCode: string; error: string }>;
    users: UserDirectoryItem[];
  }>('/api/admin/users/bulk-csv', {
    method: 'POST',
    body: JSON.stringify({ csvText }),
  });
}

export async function adminUpdateUser(
  uid: string,
  payload: {
    displayLabel?: string;
    department?: string;
    site?: string;
    jobRole?: string;
    accessLevel?: AccessLevel;
    scope?: AccessScope;
    adminRights?: AdminRights;
    active?: boolean;
  },
) {
  return apiFetch<{ user: UserDirectoryItem }>(
    `/api/admin/users/${encodeURIComponent(uid)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
}

export async function adminResetUserPassword(uid: string, temporaryPassword: string) {
  return apiFetch<{ user: UserDirectoryItem }>(
    `/api/admin/users/${encodeURIComponent(uid)}/reset-password`,
    {
      method: 'POST',
      body: JSON.stringify({ temporaryPassword }),
    },
  );
}

export async function adminResetUserTotp(uid: string) {
  return apiFetch<{ user: UserDirectoryItem }>(
    `/api/admin/users/${encodeURIComponent(uid)}/reset-totp`,
    {
      method: 'POST',
    },
  );
}

export async function adminForceLogoutUser(uid: string) {
  return apiFetch<{ user: UserDirectoryItem }>(
    `/api/admin/users/${encodeURIComponent(uid)}/force-logout`,
    {
      method: 'POST',
    },
  );
}

export async function adminCreateDepartmentGroup(name: string) {
  return apiFetch<{
    group: DepartmentGroupConfig;
    departmentGroups: DepartmentGroupConfig[];
  }>('/api/admin/department-groups', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export async function adminUpdateDepartmentGroup(
  id: string,
  patch: Partial<Pick<DepartmentGroupConfig, 'name' | 'active'>>,
) {
  return apiFetch<{
    group: DepartmentGroupConfig;
    departmentGroups: DepartmentGroupConfig[];
    departments: DepartmentConfig[];
  }>(`/api/admin/department-groups/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function adminMergeDepartmentGroups(payload: {
  sourceGroupId: string;
  targetGroupId: string;
}) {
  return apiFetch<{
    targetGroup: DepartmentGroupConfig;
    departmentGroups: DepartmentGroupConfig[];
    departments: DepartmentConfig[];
  }>('/api/admin/department-groups/merge', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminCreateDepartment(payload: {
  name: string;
  shortName: string;
  groupId: string;
  headcount: number;
}) {
  return apiFetch<{ department: DepartmentConfig; departments: DepartmentConfig[] }>(
    '/api/admin/departments',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export async function adminUpdateDepartment(
  id: string,
  patch: Partial<Pick<DepartmentConfig, 'active' | 'name' | 'shortName' | 'groupId' | 'headcount'>>,
) {
  return apiFetch<{
    department: DepartmentConfig;
    departments: DepartmentConfig[];
    users: UserDirectoryItem[];
  }>(
    `/api/admin/departments/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
}

export async function adminMergeDepartments(payload: {
  sourceDepartmentIds: string[];
  targetDepartmentId: string;
}) {
  return apiFetch<{
    targetDepartment: DepartmentConfig;
    departments: DepartmentConfig[];
    users: UserDirectoryItem[];
  }>('/api/admin/departments/merge', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminReviewDepartmentRequest(
  id: string,
  payload: {
    decision: 'approve' | 'reject';
    finalName?: string;
    shortName?: string;
    groupId?: string;
    headcount?: number;
    reviewerNote?: string;
  },
) {
  return apiFetch<{
    request: DepartmentChangeRequest;
    department?: DepartmentConfig;
    departments: DepartmentConfig[];
    departmentRequests: DepartmentChangeRequest[];
  }>(`/api/admin/department-requests/${encodeURIComponent(id)}/review`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminBulkUploadDepartmentsCsv(
  csvText: string,
  replaceExisting = false,
) {
  return apiFetch<{
    upsertedCount: number;
    errors: Array<{ row: number; error: string }>;
    departments: DepartmentConfig[];
  }>('/api/admin/departments/bulk-csv', {
    method: 'POST',
    body: JSON.stringify({ csvText, replaceExisting }),
  });
}

export async function adminCreateSite(payload: {
  name: string;
  region: Region;
  headcount: number;
  isPilot: boolean;
}) {
  return apiFetch<{ site: SiteConfig }>('/api/admin/sites', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminUpdateSite(
  id: string,
  patch: Partial<Pick<SiteConfig, 'active' | 'isPilot' | 'headcount'>>,
) {
  return apiFetch<{ site: SiteConfig }>(
    `/api/admin/sites/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
}

export async function adminBulkUploadSitesCsv(csvText: string, replaceExisting = false) {
  return apiFetch<{
    upsertedCount: number;
    errors: Array<{ row: number; error: string }>;
    sites: SiteConfig[];
  }>('/api/admin/sites/bulk-csv', {
    method: 'POST',
    body: JSON.stringify({ csvText, replaceExisting }),
  });
}

export async function adminCreateProject(payload: {
  code: string;
  name: string;
  site: string;
  headcount: number;
  isPilot: boolean;
}) {
  return apiFetch<{ project: ProjectConfig }>('/api/admin/projects', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminUpdateProject(
  id: string,
  patch: Partial<Pick<ProjectConfig, 'active' | 'isPilot' | 'name' | 'headcount'>>,
) {
  return apiFetch<{ project: ProjectConfig }>(
    `/api/admin/projects/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
}

export async function adminBulkUploadProjectsCsv(csvText: string, replaceExisting = false) {
  return apiFetch<{
    upsertedCount: number;
    errors: Array<{ row: number; error: string }>;
    projects: ProjectConfig[];
  }>('/api/admin/projects/bulk-csv', {
    method: 'POST',
    body: JSON.stringify({ csvText, replaceExisting }),
  });
}

export async function adminCreateInitiative(payload: {
  title: string;
  category: 'HR Initiative' | 'Org Event';
  launchDate: string;
  site: string;
  region: Region | 'All Regions';
  department: string;
  targetDimension: DimensionKey;
  description: string;
}) {
  return apiFetch<{ initiative: HRInitiative; initiatives: HRInitiative[] }>(
    '/api/admin/initiatives',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export async function adminDeleteInitiative(id: string) {
  return apiFetch<{ initiatives: HRInitiative[] }>(
    `/api/admin/initiatives/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export async function adminBulkUploadInitiativesCsv(csvText: string, replaceExisting = false) {
  return apiFetch<{
    createdCount: number;
    errors: Array<{ row: number; error: string }>;
    initiatives: HRInitiative[];
  }>('/api/admin/initiatives/bulk-csv', {
    method: 'POST',
    body: JSON.stringify({ csvText, replaceExisting }),
  });
}

export async function adminCreateJobRole(name: string) {
  return apiFetch<{ jobRole: JobRoleConfig }>('/api/admin/job-roles', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export async function adminUpdateJobRole(id: string, active: boolean) {
  return apiFetch<{ jobRole: JobRoleConfig }>(
    `/api/admin/job-roles/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ active }),
    },
  );
}

export async function adminUpdateSurveySettings(payload: {
  surveyQuestions?: SurveyQuestionConfig[];
  surveyCycles?: SurveyCycleConfig[];
  enabledLanguages?: SupportedLanguage[];
  reminderConfig?: ReminderConfig;
}) {
  return apiFetch('/api/admin/survey-settings', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function adminUpdateSettings(payload: {
  minGroupSize?: number;
  sessionTimeoutMinutes?: number;
  sharedDeviceTimeoutSeconds?: number;
}) {
  return apiFetch('/api/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function fetchAuditLogs() {
  return apiFetch<{
    logs: AuditLogEntry[];
    complianceChecks: Array<{
      control: string;
      status: string;
      detail: string;
    }>;
  }>('/api/audit-logs');
}

export interface SecuritySettingsPayload {
  mfaPolicy: MfaPolicy;
  sessionTimeoutMinutes: number;
  sharedDeviceTimeoutSeconds: number;
  minGroupSizeFloor: number;
  passwordPolicy: {
    employeeMinLength: number;
    privilegedMinLength: number;
    mustChangeOnFirstLogin: boolean;
  };
  lockoutPolicy: {
    maxFailedAttempts: number;
    durationMinutes: number;
  };
  superAdminEnrolledCount: number;
  updatedAt: string;
}

export async function fetchSecuritySettings() {
  return apiFetch<SecuritySettingsPayload>('/api/admin/security-settings');
}

export async function updateSecuritySettings(mfaPolicy: Partial<MfaPolicy>) {
  return apiFetch<{
    mfaPolicy: MfaPolicy;
    changes: string[];
    clearedSuperAdminEnrollments: number;
    reauthRequired: boolean;
    superAdminEnrolledCount: number;
    updatedAt: string;
  }>('/api/admin/security-settings', {
    method: 'PATCH',
    body: JSON.stringify({ mfaPolicy }),
  });
}
