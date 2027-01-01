import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type {
  AccessLevel,
  AccessScope,
  AdminRights,
  AuditLogEntry,
  Cadence,
  DashboardPeriod,
  DepartmentChangeRequest,
  DepartmentConfig,
  DepartmentGroupConfig,
  DimensionKey,
  HRActionItem,
  HRInitiative,
  JobRoleConfig,
  MfaPolicy,
  PilotFeedbackRecord,
  ProjectConfig,
  Region,
  ReminderConfig,
  ScheduledRefreshState,
  SentimentLabel,
  SiteConfig,
  StaffCategory,
  SupportedLanguage,
  SurveyCycleConfig,
  SurveyQuestionConfig,
  SurveyRatings,
  SurveyRecord,
  UrgentSafetyEscalation,
  UserDirectoryItem,
  UserSessionProfile,
} from './src/shared/types.ts';
import {
  ACCESS_MATRIX,
  DEFAULT_LIMITED_ADMIN_RIGHTS,
  DEFAULT_MFA_POLICY,
  FULL_ADMIN_RIGHTS,
  buildDynamicAccessMatrix,
  buildUserSessionProfile,
  canManageActions,
  canManageAdmin,
  canViewAggregates,
  canViewAlerts,
  canViewAuditLogs,
  canViewReports,
  canViewValidation,
  describeUserScope,
  filterActionsByAccess,
  filterAlertsByAccess,
  hasAdminRight,
  minPasswordLengthForRole,
  requiresAuthenticatorApp,
} from './src/server/accessControl.ts';
import {
  buildAnonymisedCsvExport,
  buildDashboardPayload,
  buildMonthlyReport,
  buildSuccessMetrics,
  buildValidationSample,
  detectShiftAlerts,
  type OrgContext,
} from './src/server/analyticsPipeline.ts';
import {
  buildOtpAuthUri,
  employeeCodeToInternalEmail,
  encryptTotpSecret,
  decryptTotpSecret,
  generateTotpSecret,
  hashPassword,
  internalEmailToEmployeeCode,
  isValidEmployeeCode,
  normalizeEmployeeCode,
  signHmacToken,
  validatePasswordPolicy,
  verifyHmacToken,
  verifyPassword,
  verifyTotpCode,
  type SignedChallengePayload,
  type SignedSessionPayload,
} from './src/server/authCrypto.ts';
import {
  decryptComment,
  deriveParticipationHash,
  encryptComment,
  resolveSessionSecret,
} from './src/server/crypto.ts';
import {
  draftAggregateSummaryWithGemini,
  translateAndLabelCommentWithGemini,
} from './src/server/geminiService.ts';
import {
  ALL_DIMENSIONS,
  INITIAL_DEPARTMENT_GROUPS,
  INITIAL_DEPARTMENTS,
  INITIAL_JOB_ROLES,
  INITIAL_PROJECTS,
  INITIAL_REMINDER_CONFIG,
  INITIAL_SITES,
  INITIAL_SURVEY_CYCLES,
  INITIAL_SURVEY_QUESTIONS,
  LANGUAGES,
  LEGACY_INITIAL_DEPARTMENTS,
  PILOT_SITES,
  REGIONS,
  STAFF_CATEGORIES,
  buildPreloadedTaxonomy,
  generateShortDeptName,
} from './src/server/orgData.ts';
import { scrubPII } from './src/server/privacy.ts';
import { generatePythonReproducibilityScript } from './src/server/pythonScript.ts';
import {
  loadPersistedStore,
  savePersistedStore,
  type ServerManagedUser,
} from './src/server/storePersistence.ts';

const PORT = 3000;
const LOCKOUT_MAX_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const VALID_ACCESS_LEVELS = new Set<AccessLevel>(
  ACCESS_MATRIX.map((row) => row.accessLevel),
);

function initLiveFirebaseIfConfigured(): { firebaseProjectId: string; firestoreDatabaseId: string } {
  let firebaseProjectId = '';
  let firestoreDatabaseId = '(default)';
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      if (raw.projectId && raw.projectId !== 'remixed-project-id') {
        firebaseProjectId = raw.projectId;
        firestoreDatabaseId = raw.firestoreDatabaseId || '(default)';
        if (!getApps().length) {
          initializeApp({ projectId: firebaseProjectId });
        }
      }
    }
  } catch (err) {
    console.warn('[Pulse360] Firebase config load warning:', err);
  }
  return { firebaseProjectId, firestoreDatabaseId };
}

interface AuthedRequest extends Request {
  sessionProfile?: UserSessionProfile;
}

function deriveDefaultDepartment(user: Pick<ServerManagedUser, 'department' | 'scope' | 'accessLevel'>): string {
  if (user.department?.trim()) return user.department.trim();
  if (user.scope.assignedDepartments[0]?.trim()) return user.scope.assignedDepartments[0].trim();
  return user.accessLevel === 'super_admin' || user.accessLevel === 'admin'
    ? 'IT'
    : 'Construction/Execution';
}

function deriveDefaultSite(user: Pick<ServerManagedUser, 'site' | 'scope'>): string {
  if (user.site?.trim()) return user.site.trim();
  if (user.scope.assignedSites[0]?.trim()) return user.scope.assignedSites[0].trim();
  return 'Mumbai Head Office';
}

function toDirectoryItem(user: ServerManagedUser): UserDirectoryItem {
  return {
    uid: user.uid,
    employeeCode: user.employeeCode,
    displayLabel: user.displayLabel,
    department: deriveDefaultDepartment(user),
    site: deriveDefaultSite(user),
    jobRole: user.jobRole,
    accessLevel: user.accessLevel,
    scope: user.scope,
    adminRights: user.adminRights,
    active: user.active,
    mustChangePassword: user.mustChangePassword,
    totpEnabled: user.totpEnabled,
    lockedUntil: user.lockedUntil,
    failedLoginAttempts: user.failedLoginAttempts,
    passwordInitialized: user.passwordInitialized,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
  };
}

function sanitizeScope(raw: unknown): AccessScope {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    assignedSites: Array.isArray(obj.assignedSites) ? obj.assignedSites.map(String).filter(Boolean).slice(0, 20) : [],
    assignedDepartments: Array.isArray(obj.assignedDepartments) ? obj.assignedDepartments.map(String).filter(Boolean).slice(0, 25) : [],
    assignedProjects: Array.isArray(obj.assignedProjects) ? obj.assignedProjects.map(String).filter(Boolean).slice(0, 20) : [],
    assignedRegions: Array.isArray(obj.assignedRegions)
      ? obj.assignedRegions.filter((r): r is Region => REGIONS.includes(r as Region)).slice(0, 5)
      : [],
  };
}

function hasNonEmptyScope(scope: AccessScope): boolean {
  return (
    scope.assignedSites.length > 0 ||
    scope.assignedDepartments.length > 0 ||
    scope.assignedProjects.length > 0 ||
    scope.assignedRegions.length > 0
  );
}

function sanitizeAdminRights(raw: unknown): AdminRights {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    manageUsers: typeof obj.manageUsers === 'boolean' ? obj.manageUsers : DEFAULT_LIMITED_ADMIN_RIGHTS.manageUsers,
    resetPasswordsAndMfa: typeof obj.resetPasswordsAndMfa === 'boolean' ? obj.resetPasswordsAndMfa : DEFAULT_LIMITED_ADMIN_RIGHTS.resetPasswordsAndMfa,
    assignAccessAndScope: typeof obj.assignAccessAndScope === 'boolean' ? obj.assignAccessAndScope : DEFAULT_LIMITED_ADMIN_RIGHTS.assignAccessAndScope,
    manageOrgStructure: typeof obj.manageOrgStructure === 'boolean' ? obj.manageOrgStructure : DEFAULT_LIMITED_ADMIN_RIGHTS.manageOrgStructure,
    manageSurveySettings: typeof obj.manageSurveySettings === 'boolean' ? obj.manageSurveySettings : DEFAULT_LIMITED_ADMIN_RIGHTS.manageSurveySettings,
    raiseMinGroupSize: typeof obj.raiseMinGroupSize === 'boolean' ? obj.raiseMinGroupSize : DEFAULT_LIMITED_ADMIN_RIGHTS.raiseMinGroupSize,
    viewAuditLogs: typeof obj.viewAuditLogs === 'boolean' ? obj.viewAuditLogs : DEFAULT_LIMITED_ADMIN_RIGHTS.viewAuditLogs,
  };
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function isValidRating(val: unknown): val is number {
  return typeof val === 'number' && Number.isInteger(val) && val >= 1 && val <= 5;
}

function currentPeriodKey(cadence: Cadence): string {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  if (cadence === 'monthly') return `${y}-${m}`;
  const start = new Date(Date.UTC(y, 0, 1));
  const week = Math.ceil(((d.getTime() - start.getTime()) / 86400000 + start.getUTCDay() + 1) / 7);
  return `${y}-W${String(week).padStart(2, '0')}`;
}

export async function createServerApp(
  options: { ephemeralStore?: boolean; storeFilePath?: string; disableFirebase?: boolean } = {},
) {
  const SESSION_SECRET = resolveSessionSecret();
  const { firebaseProjectId } =
    options.ephemeralStore || options.disableFirebase
      ? { firebaseProjectId: '' }
      : initLiveFirebaseIfConfigured();
  const persisted = options.ephemeralStore
    ? null
    : loadPersistedStore(options.storeFilePath);

  let superAdminInitialized = persisted?.superAdminInitialized ?? false;
  let minGroupSizeFloor = Math.max(1, Math.floor(persisted?.minGroupSizeFloor ?? 1));
  let minGroupSizeOneV1Applied = persisted?.minGroupSizeOneV1Applied ?? false;
  let sessionTimeoutMinutes = persisted?.sessionTimeoutMinutes ?? 20;
  let sharedDeviceTimeoutSeconds = persisted?.sharedDeviceTimeoutSeconds ?? 90;
  const mfaPolicy: MfaPolicy = {
    superAdmin:
      typeof persisted?.mfaPolicy?.superAdmin === 'boolean'
        ? persisted.mfaPolicy.superAdmin
        : DEFAULT_MFA_POLICY.superAdmin,
    otherAdmins:
      typeof persisted?.mfaPolicy?.otherAdmins === 'boolean'
        ? persisted.mfaPolicy.otherAdmins
        : DEFAULT_MFA_POLICY.otherAdmins,
    hr:
      typeof persisted?.mfaPolicy?.hr === 'boolean'
        ? persisted.mfaPolicy.hr
        : DEFAULT_MFA_POLICY.hr,
    leadership:
      typeof persisted?.mfaPolicy?.leadership === 'boolean'
        ? persisted.mfaPolicy.leadership
        : DEFAULT_MFA_POLICY.leadership,
    auditor:
      typeof persisted?.mfaPolicy?.auditor === 'boolean'
        ? persisted.mfaPolicy.auditor
        : DEFAULT_MFA_POLICY.auditor,
  };
  let superAdminMfaClearedV1Applied = persisted?.superAdminMfaClearedV1Applied ?? false;
  let mfaPolicyUpdatedAt = new Date().toISOString();

  let preloadedDeptGroupsV1Applied = persisted?.preloadedDeptGroupsV1Applied ?? false;
  const initialTaxonomy = persisted
    ? preloadedDeptGroupsV1Applied
      ? {
          departmentGroups: (persisted.departmentGroups?.length
            ? persisted.departmentGroups
            : INITIAL_DEPARTMENT_GROUPS
          ).map((g) => ({ ...g })),
          departments: persisted.departments.map((d) => ({ ...d })),
        }
      : buildPreloadedTaxonomy(
          persisted.departmentGroups?.length ? persisted.departmentGroups : INITIAL_DEPARTMENT_GROUPS,
          persisted.departments?.length ? persisted.departments : LEGACY_INITIAL_DEPARTMENTS,
        )
    : buildPreloadedTaxonomy();

  preloadedDeptGroupsV1Applied = true;
  const departmentGroups: DepartmentGroupConfig[] = initialTaxonomy.departmentGroups;
  const departments: DepartmentConfig[] = initialTaxonomy.departments;
  const departmentRequests: DepartmentChangeRequest[] = persisted?.departmentRequests
    ? persisted.departmentRequests.map((r) => ({ ...r }))
    : [];

  const sites: SiteConfig[] = persisted?.sites
    ? persisted.sites.map((s) => ({ ...s }))
    : INITIAL_SITES.map((s) => ({ ...s }));
  const projects: ProjectConfig[] = persisted?.projects
    ? persisted.projects.map((p) => ({ ...p }))
    : INITIAL_PROJECTS.map((p) => ({ ...p }));
  const jobRoles: JobRoleConfig[] = persisted?.jobRoles?.length
    ? persisted.jobRoles.map((r) => ({ ...r }))
    : INITIAL_JOB_ROLES.map((r) => ({ ...r }));
  const surveyQuestions: SurveyQuestionConfig[] = persisted?.surveyQuestions?.length
    ? persisted.surveyQuestions.map((q) => ({ ...q }))
    : INITIAL_SURVEY_QUESTIONS.map((q) => ({ ...q }));
  const surveyCycles: SurveyCycleConfig[] = persisted?.surveyCycles?.length
    ? persisted.surveyCycles.map((c) => ({ ...c }))
    : INITIAL_SURVEY_CYCLES.map((c) => ({ ...c }));
  let enabledLanguages: SupportedLanguage[] = persisted?.enabledLanguages?.length
    ? [...persisted.enabledLanguages]
    : LANGUAGES.map((l) => l.code);
  let reminderConfig: ReminderConfig = persisted?.reminderConfig
    ? { ...persisted.reminderConfig }
    : { ...INITIAL_REMINDER_CONFIG };

  const orgContext: OrgContext = { departmentGroups, departments, sites, projects };
  const records: SurveyRecord[] = persisted?.records
    ? persisted.records.map((r) => ({ ...r }))
    : [];
  const initiatives: HRInitiative[] = persisted?.initiatives
    ? persisted.initiatives.map((i) => ({ ...i }))
    : [];
  const actions: HRActionItem[] = persisted?.actions
    ? persisted.actions.map((a) => ({ ...a }))
    : [];
  const pilotFeedback: PilotFeedbackRecord[] = persisted?.pilotFeedback
    ? persisted.pilotFeedback.map((p) => ({ ...p }))
    : [];
  const acknowledgedAlertIds = new Set<string>(persisted?.acknowledgedAlertIds ?? []);
  const urgentEscalations: UrgentSafetyEscalation[] = persisted?.urgentEscalations
    ? [...persisted.urgentEscalations]
    : [];
  const auditLogs: AuditLogEntry[] = persisted?.auditLogs
    ? [...persisted.auditLogs]
    : [];

  const managedUsers = new Map<string, ServerManagedUser>();
  if (persisted?.users?.length) {
    for (const u of persisted.users) {
      managedUsers.set(u.uid, {
        ...u,
        department: deriveDefaultDepartment(u),
        site: deriveDefaultSite(u),
      });
    }
  }

  // Separate unlinked submission-receipt tracker (zero link to SurveyRecord)
  const participationReceipts = new Map<
    string,
    { receiptHash: string; cadence: Cadence; periodKey: string; recordedDay: string }
  >();
  if (persisted?.participationReceipts?.length) {
    for (const rec of persisted.participationReceipts) {
      participationReceipts.set(rec.receiptHash, { ...rec });
    }
  }

  let cachedAiSummary: string | null = null;

  function persistState() {
    if (options.ephemeralStore) return;
    savePersistedStore(
      {
        version: 4,
        superAdminInitialized,
        minGroupSizeFloor,
        sessionTimeoutMinutes,
        sharedDeviceTimeoutSeconds,
        mfaPolicy,
        superAdminMfaClearedV1Applied,
        minGroupSizeOneV1Applied,
        preloadedDeptGroupsV1Applied,
        departmentGroups,
        departments,
        departmentRequests,
        sites,
        projects,
        jobRoles,
        surveyQuestions,
        surveyCycles,
        enabledLanguages,
        reminderConfig,
        users: Array.from(managedUsers.values()),
        records,
        initiatives,
        participationReceipts: Array.from(participationReceipts.values()),
        auditLogs,
        actions,
        pilotFeedback,
        acknowledgedAlertIds: Array.from(acknowledgedAlertIds),
        urgentEscalations,
      },
      options.storeFilePath,
    );
  }

  function resolveActiveDepartment(rawInput: unknown): DepartmentConfig | undefined {
    const query = typeof rawInput === 'string' ? rawInput.trim().toLowerCase() : '';
    if (!query) return undefined;
    return (
      departments.find((d) => d.active && d.name.trim().toLowerCase() === query) ??
      departments.find((d) => d.active && d.shortName.trim().toLowerCase() === query)
    );
  }

  function resolveActiveSite(rawInput: unknown): SiteConfig | undefined {
    const query = typeof rawInput === 'string' ? rawInput.trim().toLowerCase() : '';
    if (!query) return undefined;
    return sites.find((s) => s.active && s.name.trim().toLowerCase() === query);
  }

  function propagateDepartmentRenameOrMerge(sourceNames: Set<string>, targetName: string) {
    const normalizedSources = new Set(Array.from(sourceNames).map((s) => s.trim().toLowerCase()));
    const matches = (val: string) => normalizedSources.has(val.trim().toLowerCase());

    for (const u of managedUsers.values()) {
      if (u.department && matches(u.department)) {
        u.department = targetName;
        u.updatedAt = new Date().toISOString();
      }
      if (u.scope.assignedDepartments.some(matches)) {
        u.scope.assignedDepartments = Array.from(
          new Set(u.scope.assignedDepartments.map((d) => (matches(d) ? targetName : d))),
        );
        u.updatedAt = new Date().toISOString();
      }
    }
    for (const r of records) {
      if (matches(r.department)) r.department = targetName;
    }
    for (const a of actions) {
      if (a.department !== 'Cross-Company' && matches(a.department)) a.department = targetName;
    }
    for (const i of initiatives) {
      if (i.department !== 'All Departments' && matches(i.department)) i.department = targetName;
    }
    for (const req of departmentRequests) {
      if (req.resolvedDepartmentName && matches(req.resolvedDepartmentName)) {
        req.resolvedDepartmentName = targetName;
      }
    }
    cachedAiSummary = null;
    runAnalyticsRefresh();
  }

  function findUserByEmployeeCode(codeRaw: string): ServerManagedUser | undefined {
    const normalized = normalizeEmployeeCode(codeRaw);
    for (const u of managedUsers.values()) {
      if (u.employeeCode === normalized) return u;
    }
    return undefined;
  }

  function recordAudit(
    profile: { uid: string; accessLevel: AccessLevel },
    action: string,
    resourceType: string,
    scopeSummary: string,
    allowed: boolean,
    reason?: string,
  ) {
    auditLogs.unshift({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      actorUid: profile.uid,
      actorAccessLevel: profile.accessLevel,
      action,
      resourceType,
      scopeSummary: scopeSummary.slice(0, 180),
      allowed,
      reason,
    });
    if (auditLogs.length > 400) {
      auditLogs.length = 400;
    }
    persistState();
  }

  // One-time migration: disable mandatory authenticator for Super Admin & clear any existing Super Admin enrollment without deleting users or data
  if (!superAdminMfaClearedV1Applied) {
    mfaPolicy.superAdmin = false;
    let clearedCount = 0;
    for (const u of managedUsers.values()) {
      if (u.accessLevel === 'super_admin' && (u.totpEnabled || u.totpSecretEnc || u.totpPendingSecretEnc)) {
        u.totpEnabled = false;
        u.totpSecretEnc = null;
        u.totpPendingSecretEnc = null;
        u.updatedAt = new Date().toISOString();
        clearedCount += 1;
      }
    }
    superAdminMfaClearedV1Applied = true;
    mfaPolicyUpdatedAt = new Date().toISOString();
    if (clearedCount > 0) {
      recordAudit(
        { uid: 'system-migration', accessLevel: 'super_admin' },
        'SECURITY_MIGRATION_CLEAR_SUPER_ADMIN_MFA',
        'security_settings',
        `Cleared existing authenticator enrollment for ${clearedCount} Super Admin account(s); set Super Admin MFA to Not required`,
        true,
      );
    } else {
      persistState();
    }
  }

  // One-time migration: lower minimum group size threshold from 10 to 1 without deleting users or data
  if (!minGroupSizeOneV1Applied) {
    const previousThreshold = minGroupSizeFloor;
    minGroupSizeFloor = 1;
    minGroupSizeOneV1Applied = true;
    if (previousThreshold !== 1) {
      recordAudit(
        { uid: 'system-migration', accessLevel: 'super_admin' },
        'SECURITY_MIGRATION_MIN_GROUP_SIZE_ONE',
        'org_settings',
        `Updated minimum group size threshold: ${previousThreshold} -> 1 (free-text comments remain withheld below 5 responses)`,
        true,
      );
    } else {
      persistState();
    }
  }

  const refreshState: ScheduledRefreshState = {
    enabled: true,
    intervalLabel: 'Daily',
    intervalMs: 24 * 60 * 60 * 1000,
    lastRefreshAt: new Date().toISOString(),
    nextRefreshAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    lastRunDurationMs: 14,
    recordsProcessed: records.length,
  };

  let refreshTimer: ReturnType<typeof setInterval> | null = null;
  function runAnalyticsRefresh() {
    const start = Date.now();
    refreshState.recordsProcessed = records.length;
    refreshState.lastRefreshAt = new Date().toISOString();
    refreshState.nextRefreshAt = new Date(Date.now() + refreshState.intervalMs).toISOString();
    refreshState.lastRunDurationMs = Math.max(4, Date.now() - start);
  }

  function rescheduleRefreshTimer() {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
    if (refreshState.enabled) {
      refreshTimer = setInterval(runAnalyticsRefresh, refreshState.intervalMs);
      refreshTimer.unref?.();
    }
  }
  rescheduleRefreshTimer();

  function issueSessionForUser(
    user: ServerManagedUser,
    sharedDeviceMode: boolean,
    totpVerified: boolean,
  ) {
    const timeoutMs = sharedDeviceMode
      ? sharedDeviceTimeoutSeconds * 1000
      : sessionTimeoutMinutes * 60 * 1000;
    const token = signHmacToken<SignedSessionPayload>(
      'p360',
      {
        uid: user.uid,
        employeeCode: user.employeeCode,
        tokenVersion: user.tokenVersion,
        totpVerified,
        sharedDeviceMode,
        iat: Date.now(),
        exp: Date.now() + timeoutMs,
      },
      SESSION_SECRET,
    );
    const profile = buildUserSessionProfile({
      uid: user.uid,
      employeeCode: user.employeeCode,
      displayLabel: user.displayLabel,
      department: deriveDefaultDepartment(user),
      site: deriveDefaultSite(user),
      jobRole: user.jobRole,
      accessLevel: user.accessLevel,
      scope: user.scope,
      adminRights: user.adminRights,
      authMethod: 'server_scrypt',
      mfaVerified: totpVerified,
      totpVerified,
      sharedDeviceMode,
    });
    return { token, profile };
  }

  function issueChallengeToken(
    user: ServerManagedUser,
    stage: SignedChallengePayload['stage'],
    sharedDeviceMode: boolean,
  ): string {
    return signHmacToken<SignedChallengePayload>(
      'chg',
      {
        uid: user.uid,
        employeeCode: user.employeeCode,
        stage,
        tokenVersion: user.tokenVersion,
        sharedDeviceMode,
        iat: Date.now(),
        exp: Date.now() + 10 * 60 * 1000,
      },
      SESSION_SECRET,
    );
  }

  async function authenticateRequest(
    req: AuthedRequest,
    res: Response,
    next: NextFunction,
  ) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Bearer token.' });
      return;
    }
    const token = authHeader.slice('Bearer '.length).trim();

    if (token.startsWith('chg.')) {
      res.status(401).json({ error: 'Incomplete login step. Complete password change or authenticator verification first.' });
      return;
    }

    // Path A: Server-signed Employee-Code session token
    if (token.startsWith('p360.')) {
      const parsed = verifyHmacToken<SignedSessionPayload>('p360', token, SESSION_SECRET);
      if (!parsed) {
        res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
        return;
      }
      const user = managedUsers.get(parsed.uid);
      if (!user) {
        res.status(401).json({ error: 'User account not found.' });
        return;
      }
      if (!user.active) {
        res.status(403).json({ error: 'Account deactivated by Administrator.' });
        return;
      }
      if (user.tokenVersion !== parsed.tokenVersion) {
        res.status(401).json({ error: 'Session revoked by Administrator or password/MFA reset.' });
        return;
      }
      if (user.mustChangePassword) {
        res.status(403).json({ error: 'Temporary password change required before continuing.' });
        return;
      }
      if (requiresAuthenticatorApp(user.accessLevel, mfaPolicy) && !parsed.totpVerified) {
        res.status(403).json({ error: 'Authenticator app verification is required.' });
        return;
      }

      req.sessionProfile = buildUserSessionProfile({
        uid: user.uid,
        employeeCode: user.employeeCode,
        displayLabel: user.displayLabel,
        department: deriveDefaultDepartment(user),
        site: deriveDefaultSite(user),
        jobRole: user.jobRole,
        accessLevel: user.accessLevel,
        scope: user.scope,
        adminRights: user.adminRights,
        authMethod: 'server_scrypt',
        mfaVerified: parsed.totpVerified,
        totpVerified: parsed.totpVerified,
        sharedDeviceMode: parsed.sharedDeviceMode,
      });
      next();
      return;
    }

    // Path B: Firebase ID Token mapped via <employee_code>@users.pulse360.internal
    if (!firebaseProjectId || !getApps().length) {
      res.status(401).json({ error: 'Invalid or expired session token.' });
      return;
    }

    try {
      const decoded = await getAuth(getApp()).verifyIdToken(token);
      const email = decoded.email ?? '';
      const mappedCode = internalEmailToEmployeeCode(email);
      if (!mappedCode) {
        res.status(403).json({ error: 'Only mapped Employee Code accounts may access Pulse360.' });
        return;
      }
      const user = findUserByEmployeeCode(mappedCode);
      if (!user || !user.active) {
        res.status(403).json({ error: 'Employee Code account inactive or unassigned.' });
        return;
      }
      if (user.mustChangePassword) {
        res.status(403).json({ error: 'Temporary password change required.' });
        return;
      }
      const totpVerified =
        !requiresAuthenticatorApp(user.accessLevel, mfaPolicy) ||
        req.headers['x-pulse360-totp-verified'] === 'true';

      req.sessionProfile = buildUserSessionProfile({
        uid: user.uid,
        employeeCode: user.employeeCode,
        displayLabel: user.displayLabel,
        department: deriveDefaultDepartment(user),
        site: deriveDefaultSite(user),
        jobRole: user.jobRole,
        accessLevel: user.accessLevel,
        scope: user.scope,
        adminRights: user.adminRights,
        authMethod: 'firebase_employee_id',
        mfaVerified: totpVerified,
        totpVerified,
      });
      next();
    } catch {
      res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }
  }

  function requirePolicy(
    predicate: (level: AccessLevel, profile: UserSessionProfile) => boolean,
    resourceName: string,
  ) {
    return (req: AuthedRequest, res: Response, next: NextFunction) => {
      const profile = req.sessionProfile;
      if (!profile) {
        res.status(401).json({ error: 'Unauthenticated.' });
        return;
      }
      if (requiresAuthenticatorApp(profile.accessLevel, mfaPolicy) && !profile.totpVerified) {
        recordAudit(
          profile,
          `ACCESS_DENIED_TOTP:${req.method} ${req.path}`,
          resourceName,
          describeUserScope(profile),
          false,
          'Authenticator code required',
        );
        res.status(403).json({
          error: `Authenticator app verification is required for ${profile.accessLevel}.`,
        });
        return;
      }
      if (!predicate(profile.accessLevel, profile)) {
        recordAudit(
          profile,
          `ACCESS_DENIED_ROLE:${req.method} ${req.path}`,
          resourceName,
          describeUserScope(profile),
          false,
          `Role ${profile.accessLevel} forbidden`,
        );
        res.status(403).json({
          error: `Access level "${profile.accessLevel}" is not permitted to access ${resourceName}.`,
        });
        return;
      }
      next();
    };
  }

  function requireAdminCapability(right: keyof AdminRights, resourceName: string) {
    return requirePolicy(
      (level, profile) => canManageAdmin(level) && hasAdminRight(profile, right),
      resourceName,
    );
  }

  function parseMinGroupSize(raw: unknown): number {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < minGroupSizeFloor) return minGroupSizeFloor;
    return Math.min(100, Math.floor(n));
  }

  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      superAdminInitialized,
      minGroupSizeFloor,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/setup/status', (_req, res) => {
    res.json({ superAdminInitialized });
  });

  // Secure one-time Super Admin creation (zero hard-coded password, permanently locks once claimed)
  app.post('/api/setup/super-admin', (req: Request, res: Response) => {
    if (superAdminInitialized) {
      res.status(403).json({
        error: 'Initial Super Admin has already been configured. Sign in with your Employee Code.',
      });
      return;
    }

    const code = normalizeEmployeeCode(String(req.body?.employeeCode ?? ''));
    const displayLabel = String(req.body?.displayLabel ?? '').trim().slice(0, 80);
    const jobRole = String(req.body?.jobRole ?? 'IT Admin').trim().slice(0, 64);
    const resolvedDept =
      resolveActiveDepartment(req.body?.department)?.name ?? 'IT';
    const resolvedSite =
      resolveActiveSite(req.body?.site)?.name ?? 'Mumbai Head Office';
    const password = String(req.body?.password ?? '');
    const sharedDeviceMode = Boolean(req.body?.sharedDeviceMode);

    if (!isValidEmployeeCode(code)) {
      res.status(400).json({
        error: 'User ID must be 2-32 alphanumeric characters (letters, digits, - or _).',
      });
      return;
    }
    if (displayLabel.length < 2) {
      res.status(400).json({ error: 'Display label (at least 2 characters) is required.' });
      return;
    }
    const policy = validatePasswordPolicy(password, 'super_admin');
    if (!policy.ok) {
      res.status(400).json({ error: policy.error });
      return;
    }
    if (findUserByEmployeeCode(code)) {
      res.status(409).json({ error: `User ID ${code} is already assigned.` });
      return;
    }

    const superNeedsMfa = requiresAuthenticatorApp('super_admin', mfaPolicy);
    const totpSecret = superNeedsMfa ? generateTotpSecret() : null;
    const now = new Date().toISOString();
    const superUser: ServerManagedUser = {
      uid: `usr-${code.toLowerCase()}-${crypto.randomUUID().slice(0, 4)}`,
      employeeCode: code,
      internalAuthEmail: employeeCodeToInternalEmail(code),
      displayLabel,
      department: resolvedDept,
      site: resolvedSite,
      jobRole: jobRole || 'IT Admin',
      accessLevel: 'super_admin',
      scope: { assignedSites: [], assignedDepartments: [], assignedProjects: [], assignedRegions: [] },
      adminRights: { ...FULL_ADMIN_RIGHTS },
      active: true,
      passwordHash: hashPassword(password),
      passwordInitialized: true,
      mustChangePassword: false,
      totpEnabled: false,
      totpPendingSecretEnc: totpSecret ? encryptTotpSecret(totpSecret) : null,
      totpSecretEnc: null,
      failedLoginAttempts: 0,
      lockedUntil: null,
      tokenVersion: 1,
      updatedAt: now,
      lastLoginAt: superNeedsMfa ? null : now,
    };

    managedUsers.set(superUser.uid, superUser);
    superAdminInitialized = true;
    superAdminMfaClearedV1Applied = true;
    recordAudit(
      { uid: superUser.uid, accessLevel: 'super_admin' },
      'SUPER_ADMIN_BOOTSTRAP_CREATED',
      'users',
      `Initial Super Admin ${superUser.employeeCode} created (${resolvedDept} · ${superNeedsMfa ? 'TOTP enrollment pending' : 'password-only login'})`,
      true,
    );

    if (superNeedsMfa && totpSecret) {
      const challengeToken = issueChallengeToken(superUser, 'totp_setup', sharedDeviceMode);
      res.status(201).json({
        status: 'totp_setup_required',
        challengeToken,
        employeeCode: superUser.employeeCode,
        internalAuthEmail: superUser.internalAuthEmail,
        secret: totpSecret,
        otpauthUri: buildOtpAuthUri(superUser.employeeCode, totpSecret),
      });
      return;
    }

    const { token, profile } = issueSessionForUser(superUser, sharedDeviceMode, false);
    res.status(201).json({
      status: 'authenticated',
      token,
      profile,
      internalAuthEmail: superUser.internalAuthEmail,
      sessionTimeoutMinutes,
      sharedDeviceTimeoutSeconds,
    });
  });

  // Public org & survey config (non-PII reference metadata for Login & Survey)
  app.get('/api/org/public', (_req, res) => {
    const activeGroupsSorted = departmentGroups
      .filter((g) => g.active)
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder);
    res.json({
      superAdminInitialized,
      departmentGroups: activeGroupsSorted,
      departments: departments.filter((d) => d.active),
      sites: sites.filter((s) => s.active),
      projects: projects.filter((p) => p.active),
      regions: REGIONS,
      jobRoles: jobRoles.filter((r) => r.active).map((r) => r.name),
      staffCategories: STAFF_CATEGORIES,
      languages: LANGUAGES.filter((l) => enabledLanguages.includes(l.code)),
      surveyQuestions: surveyQuestions.filter((q) => q.active),
      surveyCycles: surveyCycles.filter((c) => c.active),
      reminderConfig,
      pilotSites: PILOT_SITES,
      accessMatrix: buildDynamicAccessMatrix(mfaPolicy),
      minGroupSizeFloor,
      sessionTimeoutMinutes,
      sharedDeviceTimeoutSeconds,
    });
  });

  // Unlinked "Other / Request new department" submission (never attached to any survey response or employee answer)
  app.post('/api/department-requests', authenticateRequest, (req: AuthedRequest, res: Response) => {
    const requestedName = String(req.body?.requestedName ?? '').trim().slice(0, 120);
    const rawGroupId = String(req.body?.groupId ?? '').trim();
    const sourceContext = req.body?.sourceContext === 'user_form' ? 'user_form' : 'survey';
    const notes = String(req.body?.notes ?? '').trim().slice(0, 260);

    if (requestedName.length < 2) {
      res.status(400).json({ error: 'Proposed department name must be at least 2 characters.' });
      return;
    }

    const existingActive = departments.find(
      (d) => d.active && d.name.trim().toLowerCase() === requestedName.toLowerCase(),
    );
    if (existingActive) {
      res.status(409).json({
        error: `Department "${existingActive.name}" already exists under ${existingActive.groupName}. Please select it from the list.`,
      });
      return;
    }

    const targetGroup =
      departmentGroups.find((g) => g.active && g.id === rawGroupId) ??
      departmentGroups.find((g) => g.active && g.name.toLowerCase() === rawGroupId.toLowerCase()) ??
      departmentGroups.find((g) => g.active) ??
      INITIAL_DEPARTMENT_GROUPS[0];

    const duplicatePending = departmentRequests.find(
      (r) => r.status === 'pending' && r.requestedName.trim().toLowerCase() === requestedName.toLowerCase(),
    );
    if (duplicatePending) {
      res.json({ request: duplicatePending, duplicate: true });
      return;
    }

    const reqItem: DepartmentChangeRequest = {
      id: `dreq-${crypto.randomUUID().slice(0, 8)}`,
      requestedName,
      groupId: targetGroup.id,
      groupName: targetGroup.name,
      sourceContext,
      notes,
      status: 'pending',
      resolvedDepartmentName: null,
      reviewerNote: null,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    };
    departmentRequests.unshift(reqItem);
    recordAudit(
      req.sessionProfile!,
      'SUBMIT_DEPARTMENT_REQUEST',
      'departments',
      `Requested new department "${reqItem.requestedName}" under ${reqItem.groupName} (${sourceContext}; unlinked)`,
      true,
    );
    res.status(201).json({ request: reqItem });
  });

  // Employee Code + Password Login (enforces 5-attempt 15-min lockout, forced temp password change, & TOTP)
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const code = normalizeEmployeeCode(String(req.body?.employeeCode ?? ''));
    const password = String(req.body?.password ?? '');
    const sharedDeviceMode = Boolean(req.body?.sharedDeviceMode);

    if (!isValidEmployeeCode(code) || !password) {
      res.status(400).json({ error: 'User ID and password are required.' });
      return;
    }

    const user = findUserByEmployeeCode(code);
    if (!user) {
      recordAudit(
        { uid: `unknown:${code}`, accessLevel: 'employee_worker' },
        'LOGIN_FAILED_UNKNOWN_ID',
        'auth',
        `Failed login for unknown User ID ${code}`,
        false,
      );
      res.status(401).json({ error: 'Invalid User ID or password.' });
      return;
    }

    if (!user.active) {
      recordAudit(
        { uid: user.uid, accessLevel: user.accessLevel },
        'LOGIN_BLOCKED_INACTIVE',
        'auth',
        `${user.employeeCode} attempted login while deactivated`,
        false,
      );
      res.status(403).json({
        error: 'This account is deactivated. Contact IT Admin.',
      });
      return;
    }

    if (user.lockedUntil && Date.now() < user.lockedUntil) {
      const minsLeft = Math.max(1, Math.ceil((user.lockedUntil - Date.now()) / 60000));
      recordAudit(
        { uid: user.uid, accessLevel: user.accessLevel },
        'LOGIN_BLOCKED_LOCKOUT',
        'auth',
        `${user.employeeCode} blocked during 15-minute lockout`,
        false,
      );
      res.status(423).json({
        error: `Account locked after 5 failed attempts. Try again in ${minsLeft} minute(s) or contact IT Admin.`,
        lockedUntil: user.lockedUntil,
      });
      return;
    }

    if (!user.passwordInitialized || !user.passwordHash) {
      res.status(401).json({ error: 'Invalid User ID or password.' });
      return;
    }

    if (!verifyPassword(password, user.passwordHash)) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= LOCKOUT_MAX_ATTEMPTS) {
        user.lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
        recordAudit(
          { uid: user.uid, accessLevel: user.accessLevel },
          'ACCOUNT_LOCKED_15M',
          'auth',
          `${user.employeeCode} locked for 15 minutes after 5 failed password attempts`,
          false,
        );
        res.status(423).json({
          error: 'Account locked for 15 minutes after 5 failed attempts.',
          lockedUntil: user.lockedUntil,
        });
        return;
      }
      recordAudit(
        { uid: user.uid, accessLevel: user.accessLevel },
        'LOGIN_FAILED_PASSWORD',
        'auth',
        `${user.employeeCode} failed password (${user.failedLoginAttempts}/5)`,
        false,
      );
      persistState();
      res.status(401).json({ error: 'Invalid User ID or password.' });
      return;
    }

    // Valid password: reset failure counters
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    persistState();

    // 1. Must change temporary password on first login / after Admin reset
    if (user.mustChangePassword) {
      const challengeToken = issueChallengeToken(user, 'change_password', sharedDeviceMode);
      res.json({
        status: 'password_change_required',
        challengeToken,
        employeeCode: user.employeeCode,
        accessLevel: user.accessLevel,
        minPasswordLength: minPasswordLengthForRole(user.accessLevel),
        requiresTotp: requiresAuthenticatorApp(user.accessLevel, mfaPolicy),
      });
      return;
    }

    // 2. Authenticator app TOTP enforced according to server-side Security Settings policy
    if (requiresAuthenticatorApp(user.accessLevel, mfaPolicy)) {
      if (!user.totpEnabled || !user.totpSecretEnc) {
        const totpSecret = generateTotpSecret();
        user.totpPendingSecretEnc = encryptTotpSecret(totpSecret);
        persistState();
        const challengeToken = issueChallengeToken(user, 'totp_setup', sharedDeviceMode);
        res.json({
          status: 'totp_setup_required',
          challengeToken,
          employeeCode: user.employeeCode,
          secret: totpSecret,
          otpauthUri: buildOtpAuthUri(user.employeeCode, totpSecret),
        });
        return;
      }
      const challengeToken = issueChallengeToken(user, 'totp_verify', sharedDeviceMode);
      res.json({
        status: 'totp_required',
        challengeToken,
        employeeCode: user.employeeCode,
      });
      return;
    }

    // 3. Employee/Worker authenticated directly after non-temporary password
    user.lastLoginAt = new Date().toISOString();
    const { token, profile } = issueSessionForUser(user, sharedDeviceMode, false);
    recordAudit(
      { uid: user.uid, accessLevel: user.accessLevel },
      'LOGIN_SUCCESS',
      'auth',
      `${user.employeeCode} signed in (${describeUserScope(user)})`,
      true,
    );
    res.json({
      status: 'authenticated',
      token,
      profile,
      sessionTimeoutMinutes,
      sharedDeviceTimeoutSeconds,
    });
  });

  // First-Login / Reset Password Change
  app.post('/api/auth/change-password', (req: Request, res: Response) => {
    const challengeToken = String(req.body?.challengeToken ?? '');
    const newPassword = String(req.body?.newPassword ?? '');

    const chg = verifyHmacToken<SignedChallengePayload>('chg', challengeToken, SESSION_SECRET);
    if (!chg || chg.stage !== 'change_password') {
      res.status(401).json({ error: 'Password change session expired. Sign in again.' });
      return;
    }
    const user = managedUsers.get(chg.uid);
    if (!user || !user.active || user.tokenVersion !== chg.tokenVersion) {
      res.status(403).json({ error: 'Account unavailable or session invalidated.' });
      return;
    }
    if (user.lockedUntil && Date.now() < user.lockedUntil) {
      res.status(423).json({ error: 'Account is temporarily locked.' });
      return;
    }

    const policy = validatePasswordPolicy(newPassword, user.accessLevel);
    if (!policy.ok) {
      res.status(400).json({ error: policy.error });
      return;
    }
    if (user.passwordHash && verifyPassword(newPassword, user.passwordHash)) {
      res.status(400).json({ error: 'New password must be different from your temporary password.' });
      return;
    }

    user.passwordHash = hashPassword(newPassword);
    user.passwordInitialized = true;
    user.mustChangePassword = false;
    user.updatedAt = new Date().toISOString();
    recordAudit(
      { uid: user.uid, accessLevel: user.accessLevel },
      'FIRST_LOGIN_PASSWORD_CHANGED',
      'auth',
      `${user.employeeCode} set permanent password (min ${policy.minLength} chars)`,
      true,
    );

    if (requiresAuthenticatorApp(user.accessLevel, mfaPolicy)) {
      if (!user.totpEnabled || !user.totpSecretEnc) {
        const totpSecret = generateTotpSecret();
        user.totpPendingSecretEnc = encryptTotpSecret(totpSecret);
        persistState();
        const nextChallenge = issueChallengeToken(user, 'totp_setup', chg.sharedDeviceMode);
        res.json({
          status: 'totp_setup_required',
          challengeToken: nextChallenge,
          employeeCode: user.employeeCode,
          internalAuthEmail: user.internalAuthEmail,
          secret: totpSecret,
          otpauthUri: buildOtpAuthUri(user.employeeCode, totpSecret),
        });
        return;
      }
      const nextChallenge = issueChallengeToken(user, 'totp_verify', chg.sharedDeviceMode);
      res.json({
        status: 'totp_required',
        challengeToken: nextChallenge,
        employeeCode: user.employeeCode,
        internalAuthEmail: user.internalAuthEmail,
      });
      return;
    }

    user.lastLoginAt = new Date().toISOString();
    const { token, profile } = issueSessionForUser(user, chg.sharedDeviceMode, false);
    recordAudit(
      { uid: user.uid, accessLevel: user.accessLevel },
      'LOGIN_SUCCESS',
      'auth',
      `${user.employeeCode} completed password change and signed in`,
      true,
    );
    res.json({
      status: 'authenticated',
      token,
      profile,
      internalAuthEmail: user.internalAuthEmail,
      sessionTimeoutMinutes,
      sharedDeviceTimeoutSeconds,
    });
  });

  // Authenticator App TOTP Enrollment & Verification
  app.post('/api/auth/totp-verify', (req: Request, res: Response) => {
    const challengeToken = String(req.body?.challengeToken ?? '');
    const code = String(req.body?.code ?? '').trim();

    const chg = verifyHmacToken<SignedChallengePayload>('chg', challengeToken, SESSION_SECRET);
    if (!chg || (chg.stage !== 'totp_setup' && chg.stage !== 'totp_verify')) {
      res.status(401).json({ error: 'Authenticator challenge expired. Please sign in again.' });
      return;
    }

    const user = managedUsers.get(chg.uid);
    if (!user || !user.active || user.tokenVersion !== chg.tokenVersion) {
      res.status(403).json({ error: 'Account unavailable or session invalidated.' });
      return;
    }
    if (user.lockedUntil && Date.now() < user.lockedUntil) {
      const minsLeft = Math.max(1, Math.ceil((user.lockedUntil - Date.now()) / 60000));
      res.status(423).json({
        error: `Account locked for ${minsLeft} more minute(s) after 5 failed attempts.`,
      });
      return;
    }

    const encryptedSecret =
      chg.stage === 'totp_setup' ? user.totpPendingSecretEnc : user.totpSecretEnc;
    if (!encryptedSecret) {
      res.status(400).json({ error: 'Authenticator enrollment not initialized.' });
      return;
    }

    const secretBase32 = decryptTotpSecret(encryptedSecret);
    if (!verifyTotpCode(secretBase32, code)) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= LOCKOUT_MAX_ATTEMPTS) {
        user.lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
        recordAudit(
          { uid: user.uid, accessLevel: user.accessLevel },
          'ACCOUNT_LOCKED_15M_TOTP',
          'auth',
          `${user.employeeCode} locked 15m after 5 failed authenticator codes`,
          false,
        );
        res.status(423).json({
          error: 'Account locked for 15 minutes after 5 failed attempts.',
          lockedUntil: user.lockedUntil,
        });
        return;
      }
      const remaining = LOCKOUT_MAX_ATTEMPTS - user.failedLoginAttempts;
      recordAudit(
        { uid: user.uid, accessLevel: user.accessLevel },
        'TOTP_VERIFICATION_FAILED',
        'auth',
        `${user.employeeCode} failed authenticator code (${user.failedLoginAttempts}/5)`,
        false,
      );
      res.status(401).json({
        error: `Invalid 6-digit authenticator code. ${remaining} attempt(s) remaining before lock.`,
      });
      return;
    }

    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    if (chg.stage === 'totp_setup') {
      user.totpSecretEnc = user.totpPendingSecretEnc;
      user.totpPendingSecretEnc = null;
      user.totpEnabled = true;
      recordAudit(
        { uid: user.uid, accessLevel: user.accessLevel },
        'TOTP_AUTHENTICATOR_ENROLLED',
        'auth',
        `${user.employeeCode} enrolled TOTP authenticator app`,
        true,
      );
    }

    user.lastLoginAt = new Date().toISOString();
    const { token, profile } = issueSessionForUser(user, chg.sharedDeviceMode, true);
    recordAudit(
      { uid: user.uid, accessLevel: user.accessLevel },
      'LOGIN_SUCCESS_TOTP',
      'auth',
      `${user.employeeCode} signed in with verified authenticator code`,
      true,
    );
    res.json({
      status: 'authenticated',
      token,
      profile,
      sessionTimeoutMinutes,
      sharedDeviceTimeoutSeconds,
    });
  });

  app.post('/api/auth/logout', authenticateRequest, (req: AuthedRequest, res: Response) => {
    const profile = req.sessionProfile!;
    recordAudit(
      profile,
      'LOGOUT',
      'auth',
      `${profile.employeeCode} signed out${req.body?.reason ? ` (${String(req.body.reason)})` : ''}`,
      true,
    );
    res.json({ ok: true });
  });

  app.get('/api/auth/me', authenticateRequest, (req: AuthedRequest, res: Response) => {
    const profile = req.sessionProfile!;
    const cadence: Cadence = req.query.cadence === 'weekly' ? 'weekly' : 'monthly';
    const receiptHash = deriveParticipationHash(
      profile.uid,
      cadence,
      currentPeriodKey(cadence),
    );
    res.json({
      profile,
      alreadySubmittedCurrentPeriod: participationReceipts.has(receiptHash),
      sessionTimeoutMinutes,
      sharedDeviceTimeoutSeconds,
    });
  });

  // Submitted survey responses are strictly immutable (405 on any edit/delete attempt, even by Super Admin)
  for (const method of ['put', 'patch', 'delete'] as const) {
    app[method]('/api/survey', authenticateRequest, (req: AuthedRequest, res: Response) => {
      recordAudit(
        req.sessionProfile!,
        'SURVEY_EDIT_BLOCKED',
        'survey_responses',
        'Attempted mutation on immutable survey endpoint',
        false,
        'Submitted responses cannot be edited',
      );
      res.status(405).json({
        error: 'Submitted survey responses are anonymous and immutable and cannot be edited or deleted.',
      });
    });
    app[method]('/api/survey/:id', authenticateRequest, (req: AuthedRequest, res: Response) => {
      recordAudit(
        req.sessionProfile!,
        'SURVEY_EDIT_BLOCKED',
        'survey_responses',
        'Attempted mutation on individual survey response',
        false,
        'Submitted responses cannot be edited',
      );
      res.status(405).json({
        error: 'Submitted survey responses are anonymous and immutable and cannot be edited or deleted.',
      });
    });
  }

  app.get('/api/survey/:id', authenticateRequest, (req: AuthedRequest, res: Response) => {
    recordAudit(
      req.sessionProfile!,
      'SURVEY_RECORD_LOOKUP_BLOCKED',
      'survey_responses',
      'Individual response lookup forbidden for all roles',
      false,
    );
    res.status(403).json({
      error: 'Individual survey responses cannot be retrieved or linked to any person.',
    });
  });

  // Survey submission (Forbidden for Standard Admin & Auditor; also zero identity stored with response)
  app.post(
    '/api/survey',
    authenticateRequest,
    requirePolicy(
      (level) => level !== 'admin' && level !== 'auditor' && level !== 'super_admin',
      'survey_submission',
    ),
    async (req: AuthedRequest, res: Response) => {
      const profile = req.sessionProfile!;
      const {
        consentAccepted,
        site,
        department,
        projectId,
        staffCategory,
        language,
        cadence,
        ratings,
        comment,
      } = req.body ?? {};

      if (consentAccepted !== true) {
        res.status(400).json({ error: 'Explicit voluntary consent is required.' });
        return;
      }

      const siteObj = sites.find((s) => s.active && s.name === site);
      if (!siteObj) {
        res.status(400).json({ error: 'Valid active site is required.' });
        return;
      }
      const deptObj = departments.find((d) => d.active && d.name === department);
      if (!deptObj) {
        res.status(400).json({ error: 'Valid active department is required.' });
        return;
      }
      const projObj =
        projects.find((p) => p.active && p.id === projectId) ??
        projects.find((p) => p.active && p.site === siteObj.name) ??
        projects[0];

      const validStaff: StaffCategory = STAFF_CATEGORIES.includes(staffCategory)
        ? staffCategory
        : 'Permanent Staff';
      const validLang: SupportedLanguage = enabledLanguages.includes(language)
        ? language
        : enabledLanguages[0] ?? 'en';
      const validCadence: Cadence =
        cadence === 'weekly' || cadence === 'monthly' ? cadence : 'monthly';

      const activeDims = surveyQuestions.filter((q) => q.active).map((q) => q.id);
      const r = ratings as Partial<SurveyRatings> | undefined;
      const missingActive = !r || activeDims.some((dim) => !isValidRating(r[dim]));
      if (missingActive || !r) {
        res.status(400).json({
          error: 'All active survey ratings must be integers between 1 and 5.',
        });
        return;
      }

      const safeRatings: SurveyRatings = {
        workload: isValidRating(r.workload) ? r.workload : 3,
        leadershipCommunication: isValidRating(r.leadershipCommunication) ? r.leadershipCommunication : 3,
        organisationalChange: isValidRating(r.organisationalChange) ? r.organisationalChange : 3,
        recognition: isValidRating(r.recognition) ? r.recognition : 3,
        siteConditions: isValidRating(r.siteConditions) ? r.siteConditions : 3,
        safety: isValidRating(r.safety) ? r.safety : 3,
        welfareFacilities: isValidRating(r.welfareFacilities) ? r.welfareFacilities : 3,
        toolsMaterialAvailability: isValidRating(r.toolsMaterialAvailability) ? r.toolsMaterialAvailability : 3,
        wagePaymentTimeliness: isValidRating(r.wagePaymentTimeliness) ? r.wagePaymentTimeliness : 3,
        careerGrowth: isValidRating(r.careerGrowth) ? r.careerGrowth : 3,
        overallEngagement: isValidRating(r.overallEngagement) ? r.overallEngagement : 3,
      };

      const rawComment = typeof comment === 'string' ? comment.slice(0, 1500) : '';
      const redaction = scrubPII(rawComment);
      const sanitizedComment = redaction.sanitizedText || null;

      let aiSentiment: SentimentLabel | null = null;
      let aiThemes: string[] = [];
      let translatedComment: string | null = null;
      let aiStatus: 'labeled' | 'none' | 'pending_gemini' = 'none';
      let aiNotice: string | null = null;

      if (sanitizedComment) {
        try {
          const aiRes = await Promise.race([
            translateAndLabelCommentWithGemini(sanitizedComment, validLang),
            new Promise<never>((_, reject) =>
              setTimeout(
                () => reject(new Error('Gemini classification queued (timeout)')),
                3500,
              ),
            ),
          ]);
          aiSentiment = aiRes.sentiment;
          aiThemes = aiRes.themes;
          translatedComment = aiRes.translatedEnglish;
          aiStatus = 'labeled';
        } catch (err) {
          aiStatus = 'pending_gemini';
          aiNotice =
            err instanceof Error
              ? err.message
              : 'Gemini translation & labeling deferred.';
        }
      }

      const encryptedComment = sanitizedComment
        ? encryptComment(sanitizedComment)
        : null;

      const now = new Date();
      const newRecord: SurveyRecord = {
        id: `live-${crypto.randomUUID().slice(0, 8)}`,
        month: now.toISOString().slice(0, 7),
        submittedAt: now.toISOString(),
        cadence: validCadence,
        site: siteObj.name,
        region: siteObj.region,
        department: deptObj.name,
        projectId: projObj?.id ?? 'UNASSIGNED',
        projectName: projObj?.name ?? 'General',
        staffCategory: validStaff,
        language: validLang,
        ratings: safeRatings,
        encryptedComment,
        translatedComment,
        redactionsApplied: redaction.redactionsCount,
        aiSentiment,
        aiThemes,
        humanSentiment: null,
        humanThemes: null,
        validatedByHr: false,
        isSynthetic: false,
        isPilotCohort: siteObj.isPilot,
      };
      records.push(newRecord);
      cachedAiSummary = null;
      runAnalyticsRefresh();

      // Record "already submitted" in completely isolated map using HMAC hash — zero link to newRecord.id
      const periodKey = currentPeriodKey(validCadence);
      const receiptHash = deriveParticipationHash(profile.uid, validCadence, periodKey);
      participationReceipts.set(receiptHash, {
        receiptHash,
        cadence: validCadence,
        periodKey,
        recordedDay: now.toISOString().slice(0, 10),
      });
      persistState();

      res.status(201).json({
        accepted: true,
        receiptHash: receiptHash.slice(0, 12),
        periodKey,
        redactionsApplied: redaction.redactionsCount,
        redactedTypes: redaction.redactedTypes,
        encryptedAtRestAlg: encryptedComment ? encryptedComment.alg : null,
        aiStatus,
        aiSentiment,
        aiThemes,
        translatedComment,
        aiNotice,
      });
    },
  );

  // Separate Urgent Safety / Harassment Reporting Channel
  app.post(
    '/api/urgent-escalation',
    authenticateRequest,
    (req: AuthedRequest, res: Response) => {
      const { category, site } = req.body ?? {};
      const validCats = [
        'Imminent Site Hazard',
        'Harassment / POSH',
        'Wage Non-Payment Crisis',
        'Welfare Emergency',
      ];
      if (!validCats.includes(category)) {
        res.status(400).json({ error: 'Invalid urgent escalation category.' });
        return;
      }
      const ref = `URG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const channel =
        category === 'Harassment / POSH'
          ? 'Internal Complaints Committee (POSH) · confidential@epc-pulse360.example'
          : category === 'Imminent Site Hazard'
          ? '24x7 Corporate HSE Control Room · +91-22-4000-9911'
          : 'Chief Labour Welfare Officer Desk · welfare-desk@epc-pulse360.example';
      const entry: UrgentSafetyEscalation = {
        id: `esc-${crypto.randomUUID().slice(0, 8)}`,
        category,
        site: typeof site === 'string' ? site : 'Unspecified Site',
        routingChannel: channel,
        referenceCode: ref,
        submittedAt: new Date().toISOString(),
      };
      urgentEscalations.unshift(entry);
      persistState();
      res.status(201).json(entry);
    },
  );

  // Dashboard Aggregates (strictly scoped by accessLevel + scope; forbidden for employee, standard admin, auditor; allowed for super_admin)
  app.get(
    '/api/dashboard',
    authenticateRequest,
    requirePolicy(canViewAggregates, 'aggregate_dashboard'),
    (req: AuthedRequest, res: Response) => {
      const profile = req.sessionProfile!;
      const minGroupSize = parseMinGroupSize(req.query.minGroupSize);
      const payload = buildDashboardPayload(
        records,
        initiatives,
        orgContext,
        profile.accessLevel,
        profile.scope,
        {
          period: (req.query.period as DashboardPeriod | undefined) ?? 'All',
          site: req.query.site as string | undefined,
          region: req.query.region as Region | 'All' | undefined,
          department: req.query.department as string | undefined,
          projectId: req.query.projectId as string | undefined,
          cadence: req.query.cadence as Cadence | 'All' | undefined,
          minGroupSize,
        },
        refreshState.lastRefreshAt,
        cachedAiSummary,
        actions,
        acknowledgedAlertIds,
        surveyQuestions,
      );
      recordAudit(
        profile,
        'VIEW_DASHBOARD_AGGREGATES',
        'dashboard',
        payload.scopeSummary,
        true,
      );
      res.json(payload);
    },
  );

  // AI Executive Briefing (aggregates only)
  app.post(
    '/api/dashboard/ai-summary',
    authenticateRequest,
    requirePolicy(canViewAggregates, 'ai_aggregate_summary'),
    async (req: AuthedRequest, res: Response) => {
      const profile = req.sessionProfile!;
      const minGroupSize = parseMinGroupSize(req.body?.minGroupSize);
      const dash = buildDashboardPayload(
        records,
        initiatives,
        orgContext,
        profile.accessLevel,
        profile.scope,
        {
          period: (req.body?.period as DashboardPeriod | undefined) ?? 'All',
          site: req.body?.site,
          region: req.body?.region,
          department: req.body?.department,
          projectId: req.body?.projectId,
          cadence: req.body?.cadence,
          minGroupSize,
        },
        refreshState.lastRefreshAt,
        cachedAiSummary,
        actions,
        acknowledgedAlertIds,
        surveyQuestions,
      );
      const alerts = canViewAlerts(profile.accessLevel)
        ? detectShiftAlerts(
            records,
            orgContext,
            profile.accessLevel,
            profile.scope,
            minGroupSize,
            acknowledgedAlertIds,
            actions,
          )
        : [];

      try {
        const summary = await draftAggregateSummaryWithGemini({
          scopeSummary: dash.scopeSummary,
          totalResponses: dash.totalResponses ?? 0,
          participationPct: dash.overallParticipationPct ?? 0,
          overallMean: dash.overallEngagement?.mean ?? null,
          overallCiLower: dash.overallEngagement?.lower ?? null,
          overallCiUpper: dash.overallEngagement?.upper ?? null,
          sentimentBreakdown: dash.sentimentBreakdown ?? {
            positive: 0,
            neutral: 0,
            negative: 0,
            totalLabeled: 0,
          },
          topThemes: dash.themes.slice(0, 5).map((t) => ({
            theme: t.theme,
            count: t.count,
            sharePct: t.sharePct,
          })),
          visibleSites: dash.siteMetrics
            .filter((s) => !s.isSuppressed && s.overallEngagement)
            .slice(0, 10)
            .map((s) => ({
              name: s.key,
              mean: s.overallEngagement!.mean,
              ciLower: s.overallEngagement!.lower,
              ciUpper: s.overallEngagement!.upper,
              responseRate: s.responseRate ?? 0,
            })),
          suppressedCount:
            dash.suppressionSummary.belowThresholdCount +
            dash.suppressionSummary.complementaryCount,
          rolledUpCount: dash.suppressionSummary.rolledUpCount,
          activeAlerts: alerts.slice(0, 6).map((a) => ({
            groupName: a.groupName,
            dimension: a.dimensionLabel,
            delta: a.delta,
            pValue: a.pValue,
          })),
        });
        if (
          profile.accessLevel === 'hr_analyst' ||
          profile.accessLevel === 'cxo_director' ||
          profile.accessLevel === 'super_admin'
        ) {
          cachedAiSummary = summary;
        }
        res.json({ summary });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Gemini aggregate summary error.';
        res.status(502).json({ error: msg });
      }
    },
  );

  // Welch t-test Alerts (HR Head/Analyst, HR Site Partner, HSE Head, Super Admin)
  app.get(
    '/api/alerts',
    authenticateRequest,
    requirePolicy(canViewAlerts, 'welch_alerts'),
    (req: AuthedRequest, res: Response) => {
      const profile = req.sessionProfile!;
      const minGroupSize = parseMinGroupSize(req.query.minGroupSize);
      const alerts = detectShiftAlerts(
        records,
        orgContext,
        profile.accessLevel,
        profile.scope,
        minGroupSize,
        acknowledgedAlertIds,
        actions,
      );
      res.json({ minGroupSize, alerts });
    },
  );

  app.post(
    '/api/alerts/:id/acknowledge',
    authenticateRequest,
    requirePolicy(canViewAlerts, 'acknowledge_alert'),
    (req: AuthedRequest, res: Response) => {
      const id = String(req.params.id);
      if (acknowledgedAlertIds.has(id)) {
        acknowledgedAlertIds.delete(id);
      } else {
        acknowledgedAlertIds.add(id);
      }
      persistState();
      res.json({ id, acknowledged: acknowledgedAlertIds.has(id) });
    },
  );

  // HR Label Validation (ONLY hr_analyst; NEVER managers/CXO/Admin/SuperAdmin/Auditor; zero site/dept/date!)
  app.get(
    '/api/validation',
    authenticateRequest,
    requirePolicy(canViewValidation, 'hr_comment_validation'),
    (req: AuthedRequest, res: Response) => {
      const profile = req.sessionProfile!;
      const minGroupSize = parseMinGroupSize(req.query.minGroupSize);
      const sample = buildValidationSample(
        records,
        orgContext,
        profile.accessLevel,
        minGroupSize,
      );
      recordAudit(
        profile,
        'VIEW_BLIND_VALIDATION_SAMPLE',
        'validation',
        `Loaded ${sample.items.length} decrypted comments without site/dept/date`,
        true,
      );
      res.json({
        minGroupSize,
        commentMinGroupSize: Math.max(5, minGroupSize),
        commentsWithheldBelowFive: true,
        ...sample,
      });
    },
  );

  app.post(
    '/api/validation/:id',
    authenticateRequest,
    requirePolicy(canViewValidation, 'hr_comment_validation'),
    (req: AuthedRequest, res: Response) => {
      const profile = req.sessionProfile!;
      const id = String(req.params.id);
      const { humanSentiment, humanThemes } = req.body ?? {};
      if (
        humanSentiment !== 'positive' &&
        humanSentiment !== 'neutral' &&
        humanSentiment !== 'negative'
      ) {
        res.status(400).json({ error: 'Invalid sentiment label.' });
        return;
      }
      const target = records.find((r) => r.id === id);
      if (!target) {
        res.status(404).json({ error: 'Validation item not found.' });
        return;
      }
      target.humanSentiment = humanSentiment;
      target.humanThemes = Array.isArray(humanThemes)
        ? humanThemes.map(String).slice(0, 3)
        : target.aiThemes;
      target.validatedByHr = true;
      const minGroupSize = parseMinGroupSize(req.query.minGroupSize);
      res.json(
        buildValidationSample(
          records,
          orgContext,
          profile.accessLevel,
          minGroupSize,
        ),
      );
    },
  );

  app.post(
    '/api/validation/classify',
    authenticateRequest,
    requirePolicy(canViewValidation, 'hr_comment_validation'),
    async (req: AuthedRequest, res: Response) => {
      const recordId = req.body?.id as string | undefined;
      const targets = recordId
        ? records.filter((r) => r.id === recordId && r.encryptedComment)
        : records
            .filter((r) => r.encryptedComment && !r.aiSentiment)
            .slice(0, 5);
      if (targets.length === 0) {
        res.json({ classifiedCount: 0, message: 'No pending comments to classify.' });
        return;
      }
      try {
        let count = 0;
        for (const rec of targets) {
          const plaintext = decryptComment(rec.encryptedComment!);
          const out = await translateAndLabelCommentWithGemini(plaintext, rec.language);
          rec.aiSentiment = out.sentiment;
          rec.aiThemes = out.themes;
          rec.translatedComment = out.translatedEnglish;
          count += 1;
        }
        res.json({ classifiedCount: count });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Gemini classification error.';
        res.status(502).json({ error: msg });
      }
    },
  );

  // Scoped HR & Site Actions (excludes employee, standard admin, auditor; includes super_admin)
  app.get(
    '/api/actions',
    authenticateRequest,
    requirePolicy(canManageActions, 'actions_tracker'),
    (req: AuthedRequest, res: Response) => {
      const profile = req.sessionProfile!;
      const scoped = filterActionsByAccess(actions, profile.accessLevel, profile.scope);
      res.json({ actions: scoped });
    },
  );

  app.post(
    '/api/actions',
    authenticateRequest,
    requirePolicy(canManageActions, 'actions_tracker'),
    (req: AuthedRequest, res: Response) => {
      const {
        title,
        priority,
        owner,
        dueDate,
        linkedEvidence,
        linkedAlertId,
        department,
        site,
        region,
        projectId,
      } = req.body ?? {};
      if (!title || typeof title !== 'string' || !title.trim()) {
        res.status(400).json({ error: 'Action title is required.' });
        return;
      }
      if (!owner || typeof owner !== 'string' || !owner.trim()) {
        res.status(400).json({ error: 'Owner is required.' });
        return;
      }
      const now = new Date().toISOString();
      const newAction: HRActionItem = {
        id: `act-${crypto.randomUUID().slice(0, 6)}`,
        title: title.trim().slice(0, 220),
        priority:
          priority === 'High' || priority === 'Medium' || priority === 'Low'
            ? priority
            : 'Medium',
        owner: owner.trim().slice(0, 120),
        dueDate:
          typeof dueDate === 'string' && dueDate
            ? dueDate
            : new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        status: 'Open',
        linkedEvidence:
          typeof linkedEvidence === 'string' && linkedEvidence.trim()
            ? linkedEvidence.trim()
            : 'Aggregate pulse review',
        linkedAlertId: typeof linkedAlertId === 'string' ? linkedAlertId : null,
        department: typeof department === 'string' && department ? department : 'Cross-Company',
        site: typeof site === 'string' && site ? site : 'All Sites',
        region: REGIONS.includes(region) ? region : 'All Regions',
        projectId: typeof projectId === 'string' && projectId ? projectId : 'All Projects',
        createdAt: now,
        updatedAt: now,
      };
      actions.unshift(newAction);
      persistState();
      res.status(201).json({ action: newAction });
    },
  );

  app.patch(
    '/api/actions/:id',
    authenticateRequest,
    requirePolicy(canManageActions, 'actions_tracker'),
    (req: AuthedRequest, res: Response) => {
      const profile = req.sessionProfile!;
      const id = String(req.params.id);
      const scoped = filterActionsByAccess(actions, profile.accessLevel, profile.scope);
      const item = scoped.find((a) => a.id === id);
      if (!item) {
        res.status(404).json({ error: 'Action not found in your permitted scope.' });
        return;
      }
      const { status, priority, owner, dueDate } = req.body ?? {};
      if (
        status === 'Open' ||
        status === 'In Progress' ||
        status === 'Completed' ||
        status === 'Deferred'
      ) {
        item.status = status;
      }
      if (priority === 'High' || priority === 'Medium' || priority === 'Low') {
        item.priority = priority;
      }
      if (typeof owner === 'string' && owner.trim()) {
        item.owner = owner.trim();
      }
      if (typeof dueDate === 'string' && dueDate) {
        item.dueDate = dueDate;
      }
      item.updatedAt = new Date().toISOString();
      persistState();
      res.json({ action: item });
    },
  );

  // Reports & Exports (CXO, HR Head/Analyst, HSE Head, Super Admin; every export audited!)
  app.get(
    '/api/reports/monthly',
    authenticateRequest,
    requirePolicy(canViewReports, 'monthly_reports'),
    (req: AuthedRequest, res: Response) => {
      const profile = req.sessionProfile!;
      const minGroupSize = parseMinGroupSize(req.query.minGroupSize);
      const dash = buildDashboardPayload(
        records,
        initiatives,
        orgContext,
        profile.accessLevel,
        profile.scope,
        { minGroupSize },
        refreshState.lastRefreshAt,
        cachedAiSummary,
      );
      const alerts = detectShiftAlerts(
        records,
        orgContext,
        'hr_analyst',
        profile.scope,
        minGroupSize,
        acknowledgedAlertIds,
        actions,
      );
      res.json(buildMonthlyReport(dash, alerts, actions, cachedAiSummary));
    },
  );

  app.post(
    '/api/reports/export-audit',
    authenticateRequest,
    requirePolicy(canViewReports, 'monthly_report_pdf_export'),
    (req: AuthedRequest, res: Response) => {
      const format = String(req.body?.format ?? 'PDF');
      recordAudit(
        req.sessionProfile!,
        `EXPORT_REPORT_${format.toUpperCase()}`,
        'reports',
        `Monthly governance report exported (${format})`,
        true,
      );
      res.json({ ok: true });
    },
  );

  app.get(
    '/api/exports/csv',
    authenticateRequest,
    requirePolicy(canViewReports, 'anonymised_csv_export'),
    (req: AuthedRequest, res: Response) => {
      const profile = req.sessionProfile!;
      const minGroupSize = parseMinGroupSize(req.query.minGroupSize);
      const dash = buildDashboardPayload(
        records,
        initiatives,
        orgContext,
        profile.accessLevel,
        profile.scope,
        {
          period: (req.query.period as DashboardPeriod | undefined) ?? 'All',
          site: req.query.site as string | undefined,
          region: req.query.region as Region | 'All' | undefined,
          department: req.query.department as string | undefined,
          projectId: req.query.projectId as string | undefined,
          cadence: req.query.cadence as Cadence | 'All' | undefined,
          minGroupSize,
        },
        refreshState.lastRefreshAt,
        cachedAiSummary,
        actions,
        acknowledgedAlertIds,
        surveyQuestions,
      );
      const csv = buildAnonymisedCsvExport(dash);
      recordAudit(
        profile,
        'EXPORT_ANONYMISED_CSV',
        'exports',
        `Anonymised aggregates CSV exported (k>=${minGroupSize}, period=${dash.appliedFilters.period})`,
        true,
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="pulse360_epc_anonymised_aggregates.csv"',
      );
      res.send(csv);
    },
  );

  app.get(
    '/api/exports/python',
    authenticateRequest,
    requirePolicy(canViewReports, 'python_reproducibility_script'),
    (req: AuthedRequest, res: Response) => {
      const minGroupSize = parseMinGroupSize(req.query.minGroupSize);
      const script = generatePythonReproducibilityScript(minGroupSize);
      recordAudit(
        req.sessionProfile!,
        'EXPORT_PYTHON_SCRIPT',
        'exports',
        `Python/Pandas reproducibility script exported (k>=${minGroupSize})`,
        true,
      );
      res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="pulse360_analysis.py"',
      );
      res.send(script);
    },
  );

  // Governance & Pilot Feedback
  app.get(
    '/api/governance',
    authenticateRequest,
    (req: AuthedRequest, res: Response) => {
      const profile = req.sessionProfile!;
      const minGroupSize = parseMinGroupSize(req.query.minGroupSize);
      const canSeeStats = canViewAggregates(profile.accessLevel);

      let successMetrics = null;
      if (canSeeStats) {
        const dash = buildDashboardPayload(
          records,
          initiatives,
          orgContext,
          'hr_analyst',
          { assignedSites: [], assignedDepartments: [], assignedProjects: [], assignedRegions: [] },
          { minGroupSize },
          refreshState.lastRefreshAt,
          cachedAiSummary,
        );
        const val = buildValidationSample(records, orgContext, 'hr_analyst', minGroupSize);
        successMetrics = buildSuccessMetrics(records, dash, val, actions, pilotFeedback);
      }

      const pilotSummary = {
        cohortSites: PILOT_SITES,
        responsesCount: pilotFeedback.length,
        avgTrustScore:
          pilotFeedback.length > 0
            ? Math.round(
                (pilotFeedback.reduce((s, p) => s + p.trustScore, 0) /
                  pilotFeedback.length) *
                  100,
              ) / 100
            : null,
        avgUsabilityScore:
          pilotFeedback.length > 0
            ? Math.round(
                (pilotFeedback.reduce((s, p) => s + p.usabilityScore, 0) /
                  pilotFeedback.length) *
                  100,
              ) / 100
            : null,
        avgConsentClarity:
          pilotFeedback.length > 0
            ? Math.round(
                (pilotFeedback.reduce((s, p) => s + p.clarityOfConsent, 0) /
                  pilotFeedback.length) *
                  100,
              ) / 100
            : null,
        avgLanguageEase:
          pilotFeedback.length > 0
            ? Math.round(
                (pilotFeedback.reduce((s, p) => s + p.languageEaseScore, 0) /
                  pilotFeedback.length) *
                  100,
              ) / 100
            : null,
        recommendRatePct:
          pilotFeedback.length > 0
            ? Math.round(
                (pilotFeedback.filter((p) => p.wouldRecommend).length /
                  pilotFeedback.length) *
                  1000,
              ) / 10
            : null,
        feedbackEntries:
          profile.accessLevel === 'hr_analyst' ? pilotFeedback : [],
      };

      res.json({
        minGroupSize,
        successMetrics,
        pilotSummary,
        refreshState,
        urgentEscalationCount:
          profile.accessLevel === 'hr_analyst' ||
          profile.accessLevel === 'auditor' ||
          profile.accessLevel === 'super_admin'
            ? urgentEscalations.length
            : undefined,
      });
    },
  );

  app.post(
    '/api/pilot-feedback',
    authenticateRequest,
    requirePolicy(
      (level) => level !== 'admin' && level !== 'auditor' && level !== 'super_admin',
      'pilot_feedback',
    ),
    (req: AuthedRequest, res: Response) => {
      const {
        cohortSite,
        trustScore,
        usabilityScore,
        clarityOfConsent,
        languageEaseScore,
        wouldRecommend,
        note,
      } = req.body ?? {};
      if (
        !isValidRating(trustScore) ||
        !isValidRating(usabilityScore) ||
        !isValidRating(clarityOfConsent) ||
        !isValidRating(languageEaseScore ?? 5)
      ) {
        res.status(400).json({ error: 'All pilot ratings must be integers 1–5.' });
        return;
      }
      const scrubbed = scrubPII(typeof note === 'string' ? note.slice(0, 600) : '');
      const entry: PilotFeedbackRecord = {
        id: `pilot-${crypto.randomUUID().slice(0, 6)}`,
        submittedAt: new Date().toISOString(),
        cohortSite: PILOT_SITES.includes(cohortSite) ? cohortSite : 'Mumbai Head Office',
        trustScore,
        usabilityScore,
        clarityOfConsent,
        languageEaseScore: languageEaseScore ?? 5,
        wouldRecommend: Boolean(wouldRecommend),
        sanitizedNote: scrubbed.sanitizedText || null,
      };
      pilotFeedback.unshift(entry);
      persistState();
      res.status(201).json({ entry });
    },
  );

  // Admin & Super Admin Console endpoints
  app.get(
    '/api/admin/overview',
    authenticateRequest,
    requirePolicy(canManageAdmin, 'admin_console'),
    (req: AuthedRequest, res: Response) => {
      recordAudit(
        req.sessionProfile!,
        'VIEW_ADMIN_DIRECTORY',
        'admin',
        'Users, roles, org structure & survey settings (zero raw response content)',
        true,
      );
      res.json({
        departmentGroups: departmentGroups
          .slice()
          .sort((a, b) => a.sortOrder - b.sortOrder),
        departments,
        departmentRequests,
        sites,
        projects,
        initiatives,
        jobRoles,
        surveyQuestions,
        surveyCycles,
        enabledLanguages,
        allLanguages: LANGUAGES,
        reminderConfig,
        users: Array.from(managedUsers.values()).map(toDirectoryItem),
        settings: {
          minGroupSizeFloor,
          sessionTimeoutMinutes,
          sharedDeviceTimeoutSeconds,
        },
        mfaPolicy,
        refreshState,
      });
    },
  );

  // Create Single User with Temporary Password
  app.post(
    '/api/admin/users',
    authenticateRequest,
    requireAdminCapability('manageUsers', 'admin_create_user'),
    (req: AuthedRequest, res: Response) => {
      const actor = req.sessionProfile!;
      const code = normalizeEmployeeCode(String(req.body?.employeeCode ?? ''));
      const displayLabel = String(req.body?.displayLabel ?? '').trim().slice(0, 80);
      const deptObj = resolveActiveDepartment(req.body?.department);
      const siteRaw = req.body?.site;
      const siteObj = siteRaw
        ? resolveActiveSite(siteRaw)
        : resolveActiveSite('Mumbai Head Office') ?? sites.find((s) => s.active);
      const jobRole = String(req.body?.jobRole ?? 'Technician').trim().slice(0, 64);
      const accessLevel = String(req.body?.accessLevel ?? 'employee_worker') as AccessLevel;
      const temporaryPassword = String(req.body?.temporaryPassword ?? '');
      const scope = sanitizeScope(req.body?.scope);
      const reqAdminRights = req.body?.adminRights;

      if (!isValidEmployeeCode(code)) {
        res.status(400).json({ error: 'Valid Employee Code (2-32 alphanumeric chars) is required.' });
        return;
      }
      if (findUserByEmployeeCode(code)) {
        res.status(409).json({ error: `Employee Code ${code} already exists.` });
        return;
      }
      if (displayLabel.length < 1) {
        res.status(400).json({ error: 'Display alias is required.' });
        return;
      }
      if (!deptObj) {
        res.status(400).json({ error: 'Valid active department is required.' });
        return;
      }
      if (!siteObj) {
        res.status(400).json({ error: 'Valid active site is required.' });
        return;
      }
      if (!VALID_ACCESS_LEVELS.has(accessLevel)) {
        res.status(400).json({ error: 'Invalid access level.' });
        return;
      }
      if ((accessLevel === 'super_admin' || accessLevel === 'admin') && actor.accessLevel !== 'super_admin') {
        recordAudit(actor, 'CREATE_ADMIN_DENIED', 'users', `Limited admin tried creating ${accessLevel}`, false);
        res.status(403).json({ error: 'Only Super Admin can create Admin or Super Admin accounts.' });
        return;
      }
      if (!hasAdminRight(actor, 'assignAccessAndScope') && (accessLevel !== 'employee_worker' || hasNonEmptyScope(scope))) {
        res.status(403).json({ error: 'Your Admin rights do not permit assigning privileged access levels or scopes.' });
        return;
      }

      const policy = validatePasswordPolicy(temporaryPassword, accessLevel);
      if (!policy.ok) {
        res.status(400).json({ error: policy.error });
        return;
      }

      const now = new Date().toISOString();
      const newUser: ServerManagedUser = {
        uid: `usr-${code.toLowerCase()}-${crypto.randomUUID().slice(0, 4)}`,
        employeeCode: code,
        internalAuthEmail: employeeCodeToInternalEmail(code),
        displayLabel,
        department: deptObj.name,
        site: siteObj.name,
        jobRole,
        accessLevel,
        scope,
        adminRights:
          accessLevel === 'super_admin'
            ? { ...FULL_ADMIN_RIGHTS }
            : accessLevel === 'admin'
            ? sanitizeAdminRights(reqAdminRights)
            : null,
        active: true,
        passwordHash: hashPassword(temporaryPassword),
        passwordInitialized: true,
        mustChangePassword: true,
        totpEnabled: false,
        totpPendingSecretEnc: null,
        totpSecretEnc: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: 1,
        updatedAt: now,
        lastLoginAt: null,
      };
      managedUsers.set(newUser.uid, newUser);
      recordAudit(
        actor,
        'CREATE_USER',
        'users',
        `${newUser.employeeCode} (${newUser.department} · ${newUser.site} · ${newUser.accessLevel} · ${newUser.jobRole})`,
        true,
      );
      res.status(201).json({ user: toDirectoryItem(newUser) });
    },
  );

  // Bulk CSV User Upload
  app.post(
    '/api/admin/users/bulk-csv',
    authenticateRequest,
    requireAdminCapability('manageUsers', 'admin_bulk_csv_users'),
    (req: AuthedRequest, res: Response) => {
      const actor = req.sessionProfile!;
      const csvText = String(req.body?.csvText ?? '');
      const lines = csvText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      if (lines.length < 2) {
        res.status(400).json({
          error: 'CSV must include a header row and at least one user row.',
        });
        return;
      }

      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const colIdx = (name: string) => headers.indexOf(name.toLowerCase());
      const iCode = colIdx('employeecode');
      const iLabel = colIdx('displaylabel');
      const iDept = colIdx('department');
      const iSite = colIdx('site');
      const iRole = colIdx('jobrole');
      const iLevel = colIdx('accesslevel');
      const iPass = colIdx('temporarypassword');
      const iSites = colIdx('sites');
      const iDepts = colIdx('departments');
      const iProjs = colIdx('projects');
      const iRegs = colIdx('regions');

      if (iCode === -1 || iPass === -1 || iDept === -1) {
        res.status(400).json({
          error: 'CSV header must include "employeeCode", "department", and "temporaryPassword".',
        });
        return;
      }

      let createdCount = 0;
      const errors: Array<{ row: number; employeeCode: string; error: string }> = [];
      const now = new Date().toISOString();

      for (let r = 1; r < lines.length; r++) {
        const cols = parseCsvLine(lines[r]);
        const code = normalizeEmployeeCode(cols[iCode] ?? '');
        const label = (iLabel >= 0 ? cols[iLabel] : '') || code;
        const deptRaw = (cols[iDept] ?? '').trim();
        const deptObj = resolveActiveDepartment(deptRaw);
        const siteRaw = iSite >= 0 ? (cols[iSite] ?? '').trim() : '';
        const siteObj = siteRaw
          ? resolveActiveSite(siteRaw)
          : resolveActiveSite('Mumbai Head Office') ?? sites.find((s) => s.active);
        const jobRole = (iRole >= 0 ? cols[iRole] : '') || 'Technician';
        const accessLevel = ((iLevel >= 0 ? cols[iLevel] : '') || 'employee_worker') as AccessLevel;
        const tempPass = cols[iPass] ?? '';

        const splitList = (idx: number) =>
          idx >= 0 && cols[idx]
            ? cols[idx].split(/[|;]/).map((s) => s.trim()).filter(Boolean)
            : [];

        const scope = sanitizeScope({
          assignedSites: splitList(iSites),
          assignedDepartments: splitList(iDepts),
          assignedProjects: splitList(iProjs),
          assignedRegions: splitList(iRegs),
        });

        if (!isValidEmployeeCode(code)) {
          errors.push({ row: r + 1, employeeCode: code || '(empty)', error: 'Invalid employeeCode' });
          continue;
        }
        if (findUserByEmployeeCode(code)) {
          errors.push({ row: r + 1, employeeCode: code, error: 'Duplicate employeeCode already exists' });
          continue;
        }
        if (!deptObj) {
          errors.push({
            row: r + 1,
            employeeCode: code,
            error: deptRaw
              ? `Unknown or inactive department "${deptRaw}"`
              : 'Department is required',
          });
          continue;
        }
        if (!siteObj) {
          errors.push({
            row: r + 1,
            employeeCode: code,
            error: `Unknown or inactive site "${siteRaw}"`,
          });
          continue;
        }
        if (!VALID_ACCESS_LEVELS.has(accessLevel)) {
          errors.push({ row: r + 1, employeeCode: code, error: `Unknown accessLevel "${accessLevel}"` });
          continue;
        }
        if ((accessLevel === 'super_admin' || accessLevel === 'admin') && actor.accessLevel !== 'super_admin') {
          errors.push({ row: r + 1, employeeCode: code, error: 'Only Super Admin can create Admin accounts' });
          continue;
        }
        if (!hasAdminRight(actor, 'assignAccessAndScope') && (accessLevel !== 'employee_worker' || hasNonEmptyScope(scope))) {
          errors.push({ row: r + 1, employeeCode: code, error: 'Missing assignAccessAndScope permission' });
          continue;
        }
        const policy = validatePasswordPolicy(tempPass, accessLevel);
        if (!policy.ok) {
          errors.push({ row: r + 1, employeeCode: code, error: policy.error ?? 'Weak temporary password' });
          continue;
        }

        const newUser: ServerManagedUser = {
          uid: `usr-${code.toLowerCase()}-${crypto.randomUUID().slice(0, 4)}`,
          employeeCode: code,
          internalAuthEmail: employeeCodeToInternalEmail(code),
          displayLabel: label.slice(0, 80),
          department: deptObj.name,
          site: siteObj.name,
          jobRole: jobRole.slice(0, 64),
          accessLevel,
          scope,
          adminRights:
            accessLevel === 'super_admin'
              ? { ...FULL_ADMIN_RIGHTS }
              : accessLevel === 'admin'
              ? { ...DEFAULT_LIMITED_ADMIN_RIGHTS }
              : null,
          active: true,
          passwordHash: hashPassword(tempPass),
          passwordInitialized: true,
          mustChangePassword: true,
          totpEnabled: false,
          totpPendingSecretEnc: null,
          totpSecretEnc: null,
          failedLoginAttempts: 0,
          lockedUntil: null,
          tokenVersion: 1,
          updatedAt: now,
          lastLoginAt: null,
        };
        managedUsers.set(newUser.uid, newUser);
        createdCount += 1;
      }

      recordAudit(
        actor,
        'BULK_UPLOAD_USERS_CSV',
        'users',
        `Created ${createdCount} users via CSV (${errors.length} skipped)`,
        true,
      );
      res.status(201).json({
        createdCount,
        errors,
        users: Array.from(managedUsers.values()).map(toDirectoryItem),
      });
    },
  );

  // Edit User Profile, Department, Site, Access Level, Scope, Admin Rights, Active/Deactivated Status
  app.patch(
    '/api/admin/users/:uid',
    authenticateRequest,
    requireAdminCapability('manageUsers', 'admin_user_update'),
    (req: AuthedRequest, res: Response) => {
      const actor = req.sessionProfile!;
      const uid = String(req.params.uid);
      const existing = managedUsers.get(uid);
      if (!existing) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      if (
        (existing.accessLevel === 'super_admin' || existing.accessLevel === 'admin') &&
        actor.accessLevel !== 'super_admin'
      ) {
        recordAudit(
          actor,
          'ADMIN_HIERARCHY_VIOLATION',
          'users',
          `Limited Admin tried modifying ${existing.employeeCode} (${existing.accessLevel})`,
          false,
        );
        res.status(403).json({
          error: 'Limited Admins cannot modify Admin or Super Admin accounts.',
        });
        return;
      }

      const { displayLabel, department, site, jobRole, accessLevel, scope, adminRights, active } = req.body ?? {};

      if (department !== undefined) {
        const deptObj = resolveActiveDepartment(department);
        if (!deptObj) {
          res.status(400).json({ error: 'Valid active department is required.' });
          return;
        }
        existing.department = deptObj.name;
      }
      if (site !== undefined) {
        const siteObj = resolveActiveSite(site);
        if (!siteObj) {
          res.status(400).json({ error: 'Valid active site is required.' });
          return;
        }
        existing.site = siteObj.name;
      }

      // Check privilege/scope mutation rights
      const accessChanging = accessLevel !== undefined && accessLevel !== existing.accessLevel;
      const scopeChanging = scope !== undefined;
      const rightsChanging = adminRights !== undefined;

      if ((accessChanging || scopeChanging || rightsChanging) && !hasAdminRight(actor, 'assignAccessAndScope')) {
        recordAudit(
          actor,
          'ASSIGN_ACCESS_DENIED',
          'users',
          `Limited Admin ${actor.employeeCode} lacks assignAccessAndScope right`,
          false,
        );
        res.status(403).json({
          error: 'Your Admin account does not have permission to change access levels or scopes.',
        });
        return;
      }

      if (accessChanging) {
        if (!VALID_ACCESS_LEVELS.has(accessLevel)) {
          res.status(400).json({ error: 'Invalid access level.' });
          return;
        }
        if ((accessLevel === 'super_admin' || accessLevel === 'admin') && actor.accessLevel !== 'super_admin') {
          res.status(403).json({ error: 'Only Super Admin can grant Admin or Super Admin access.' });
          return;
        }
        if (existing.accessLevel === 'super_admin' && accessLevel !== 'super_admin') {
          const activeSupers = Array.from(managedUsers.values()).filter(
            (u) => u.active && u.accessLevel === 'super_admin',
          );
          if (activeSupers.length <= 1) {
            res.status(400).json({ error: 'At least one active Super Admin must remain.' });
            return;
          }
        }
        existing.accessLevel = accessLevel;
        if (accessLevel === 'super_admin') {
          existing.adminRights = { ...FULL_ADMIN_RIGHTS };
        } else if (accessLevel === 'admin') {
          existing.adminRights = sanitizeAdminRights(adminRights ?? existing.adminRights);
        } else {
          existing.adminRights = null;
        }
        existing.tokenVersion += 1; // Force re-login / MFA check upon privilege change
      } else if (rightsChanging && existing.accessLevel === 'admin') {
        if (actor.accessLevel !== 'super_admin') {
          res.status(403).json({ error: 'Only Super Admin can change Admin rights.' });
          return;
        }
        existing.adminRights = sanitizeAdminRights(adminRights);
        existing.tokenVersion += 1;
      }

      if (typeof displayLabel === 'string' && displayLabel.trim().length >= 1) {
        existing.displayLabel = displayLabel.trim().slice(0, 80);
      }
      if (typeof jobRole === 'string' && jobRole.trim().length >= 2) {
        existing.jobRole = jobRole.trim().slice(0, 64);
      }
      if (scopeChanging) {
        existing.scope = sanitizeScope(scope);
      }

      if (typeof active === 'boolean' && active !== existing.active) {
        if (!active && existing.uid === actor.uid) {
          res.status(400).json({ error: 'You cannot deactivate your own active session.' });
          return;
        }
        if (!active && existing.accessLevel === 'super_admin') {
          const activeSupers = Array.from(managedUsers.values()).filter(
            (u) => u.active && u.accessLevel === 'super_admin',
          );
          if (activeSupers.length <= 1) {
            res.status(400).json({ error: 'At least one active Super Admin must remain.' });
            return;
          }
        }
        existing.active = active;
        if (!active) {
          existing.tokenVersion += 1;
        }
        recordAudit(
          actor,
          active ? 'REACTIVATE_USER' : 'DEACTIVATE_USER',
          'users',
          `${existing.employeeCode} (${existing.accessLevel}) ${active ? 'reactivated' : 'deactivated'}`,
          true,
        );
      }

      existing.updatedAt = new Date().toISOString();
      if (accessChanging || scopeChanging || rightsChanging) {
        recordAudit(
          actor,
          'UPDATE_USER_ACCESS_SCOPE',
          'users',
          `${existing.employeeCode} -> ${existing.accessLevel} (${describeUserScope(existing)})`,
          true,
        );
      } else {
        recordAudit(
          actor,
          'UPDATE_USER_PROFILE',
          'users',
          `${existing.employeeCode} profile updated (${existing.department ?? '—'} · ${existing.site ?? '—'} · ${existing.jobRole})`,
          true,
        );
      }
      res.json({ user: toDirectoryItem(existing) });
    },
  );

  // Admin / Super Admin Password Reset (issues temporary password & requires change at next login)
  app.post(
    '/api/admin/users/:uid/reset-password',
    authenticateRequest,
    requireAdminCapability('resetPasswordsAndMfa', 'admin_reset_password'),
    (req: AuthedRequest, res: Response) => {
      const actor = req.sessionProfile!;
      const uid = String(req.params.uid);
      const target = managedUsers.get(uid);
      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      if (
        (target.accessLevel === 'super_admin' || target.accessLevel === 'admin') &&
        actor.accessLevel !== 'super_admin'
      ) {
        res.status(403).json({ error: 'Limited Admins cannot reset Admin or Super Admin passwords.' });
        return;
      }

      const temporaryPassword = String(req.body?.temporaryPassword ?? '');
      const policy = validatePasswordPolicy(temporaryPassword, target.accessLevel);
      if (!policy.ok) {
        res.status(400).json({ error: policy.error });
        return;
      }

      target.passwordHash = hashPassword(temporaryPassword);
      target.passwordInitialized = true;
      target.mustChangePassword = true;
      target.failedLoginAttempts = 0;
      target.lockedUntil = null;
      target.tokenVersion += 1;
      target.updatedAt = new Date().toISOString();

      recordAudit(
        actor,
        'ADMIN_RESET_PASSWORD',
        'users',
        `Temporary password issued & lockout cleared for ${target.employeeCode}`,
        true,
      );
      res.json({ user: toDirectoryItem(target) });
    },
  );

  // Admin / Super Admin Reset Authenticator App (TOTP)
  app.post(
    '/api/admin/users/:uid/reset-totp',
    authenticateRequest,
    requireAdminCapability('resetPasswordsAndMfa', 'admin_reset_totp'),
    (req: AuthedRequest, res: Response) => {
      const actor = req.sessionProfile!;
      const uid = String(req.params.uid);
      const target = managedUsers.get(uid);
      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      if (
        (target.accessLevel === 'super_admin' || target.accessLevel === 'admin') &&
        actor.accessLevel !== 'super_admin'
      ) {
        res.status(403).json({ error: 'Limited Admins cannot reset Admin or Super Admin authenticators.' });
        return;
      }

      target.totpEnabled = false;
      target.totpSecretEnc = null;
      target.totpPendingSecretEnc = null;
      target.failedLoginAttempts = 0;
      target.lockedUntil = null;
      target.tokenVersion += 1;
      target.updatedAt = new Date().toISOString();

      recordAudit(
        actor,
        'ADMIN_RESET_TOTP',
        'users',
        `Authenticator enrollment reset for ${target.employeeCode}`,
        true,
      );
      res.json({ user: toDirectoryItem(target) });
    },
  );

  // Admin / Super Admin Force Logout (immediately invalidates active Bearer tokens via tokenVersion bump)
  app.post(
    '/api/admin/users/:uid/force-logout',
    authenticateRequest,
    requireAdminCapability('resetPasswordsAndMfa', 'admin_force_logout'),
    (req: AuthedRequest, res: Response) => {
      const actor = req.sessionProfile!;
      const uid = String(req.params.uid);
      const target = managedUsers.get(uid);
      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      if (
        (target.accessLevel === 'super_admin' || target.accessLevel === 'admin') &&
        actor.accessLevel !== 'super_admin'
      ) {
        res.status(403).json({ error: 'Limited Admins cannot force-logout Admin or Super Admin sessions.' });
        return;
      }
      target.tokenVersion += 1;
      target.updatedAt = new Date().toISOString();
      recordAudit(
        actor,
        'ADMIN_FORCE_LOGOUT',
        'users',
        `All active sessions revoked for ${target.employeeCode}`,
        true,
      );
      res.json({ user: toDirectoryItem(target) });
    },
  );

  // Organisation Management: Department Groups, Departments (Add/Rename/Merge/Deactivate), Requests
  app.post(
    '/api/admin/department-groups',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_department_groups'),
    (req: AuthedRequest, res: Response) => {
      const name = String(req.body?.name ?? '').trim().slice(0, 80);
      if (name.length < 2) {
        res.status(400).json({ error: 'Department group name (at least 2 characters) is required.' });
        return;
      }
      if (departmentGroups.some((g) => g.name.trim().toLowerCase() === name.toLowerCase())) {
        res.status(409).json({ error: `Department group "${name}" already exists.` });
        return;
      }
      const nextSort = departmentGroups.reduce((m, g) => Math.max(m, g.sortOrder), 0) + 1;
      const group: DepartmentGroupConfig = {
        id: `grp-${crypto.randomUUID().slice(0, 6)}`,
        name,
        sortOrder: nextSort,
        active: true,
      };
      departmentGroups.push(group);
      recordAudit(req.sessionProfile!, 'ADD_DEPARTMENT_GROUP', 'department_groups', group.name, true);
      res.status(201).json({
        group,
        departmentGroups: departmentGroups.slice().sort((a, b) => a.sortOrder - b.sortOrder),
      });
    },
  );

  app.patch(
    '/api/admin/department-groups/:id',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_department_groups'),
    (req: AuthedRequest, res: Response) => {
      const group = departmentGroups.find((g) => g.id === req.params.id);
      if (!group) {
        res.status(404).json({ error: 'Department group not found.' });
        return;
      }
      if (typeof req.body?.active === 'boolean') {
        if (!req.body.active) {
          const otherActive = departmentGroups.some((g) => g.id !== group.id && g.active);
          if (!otherActive) {
            res.status(400).json({ error: 'At least one active department group must remain.' });
            return;
          }
        }
        group.active = req.body.active;
      }
      if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
        const nextName = req.body.name.trim().slice(0, 80);
        const dup = departmentGroups.find(
          (g) => g.id !== group.id && g.name.trim().toLowerCase() === nextName.toLowerCase(),
        );
        if (dup) {
          res.status(409).json({ error: `Department group "${nextName}" already exists.` });
          return;
        }
        group.name = nextName;
        for (const d of departments) {
          if (d.groupId === group.id) d.groupName = nextName;
        }
        for (const r of departmentRequests) {
          if (r.groupId === group.id) r.groupName = nextName;
        }
      }
      recordAudit(
        req.sessionProfile!,
        'UPDATE_DEPARTMENT_GROUP',
        'department_groups',
        `${group.name} (active=${group.active})`,
        true,
      );
      res.json({
        group,
        departmentGroups: departmentGroups.slice().sort((a, b) => a.sortOrder - b.sortOrder),
        departments,
      });
    },
  );

  app.post(
    '/api/admin/department-groups/merge',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_department_groups_merge'),
    (req: AuthedRequest, res: Response) => {
      const sourceGroupId = String(req.body?.sourceGroupId ?? '');
      const targetGroupId = String(req.body?.targetGroupId ?? '');
      if (!sourceGroupId || !targetGroupId || sourceGroupId === targetGroupId) {
        res.status(400).json({ error: 'Select two distinct department groups to merge.' });
        return;
      }
      const sourceGroup = departmentGroups.find((g) => g.id === sourceGroupId);
      const targetGroup = departmentGroups.find((g) => g.id === targetGroupId);
      if (!sourceGroup || !targetGroup) {
        res.status(404).json({ error: 'Source or target department group not found.' });
        return;
      }
      targetGroup.active = true;
      let movedDepts = 0;
      for (const d of departments) {
        if (d.groupId === sourceGroup.id) {
          d.groupId = targetGroup.id;
          d.groupName = targetGroup.name;
          movedDepts += 1;
        }
      }
      for (const r of departmentRequests) {
        if (r.groupId === sourceGroup.id) {
          r.groupId = targetGroup.id;
          r.groupName = targetGroup.name;
        }
      }
      sourceGroup.active = false;
      cachedAiSummary = null;
      runAnalyticsRefresh();
      recordAudit(
        req.sessionProfile!,
        'MERGE_DEPARTMENT_GROUPS',
        'department_groups',
        `Merged "${sourceGroup.name}" -> "${targetGroup.name}" (${movedDepts} departments reassigned, zero data lost)`,
        true,
      );
      res.json({
        targetGroup,
        departmentGroups: departmentGroups.slice().sort((a, b) => a.sortOrder - b.sortOrder),
        departments,
      });
    },
  );

  app.post(
    '/api/admin/departments',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_departments'),
    (req: AuthedRequest, res: Response) => {
      const { name, shortName, headcount, groupId } = req.body ?? {};
      if (!name || typeof name !== 'string' || name.trim().length < 2) {
        res.status(400).json({ error: 'Department name is required.' });
        return;
      }
      const cleanName = name.trim().slice(0, 120);
      if (departments.some((d) => d.name.trim().toLowerCase() === cleanName.toLowerCase())) {
        res.status(409).json({ error: `Department "${cleanName}" already exists.` });
        return;
      }
      const targetGroup =
        departmentGroups.find((g) => g.id === groupId && g.active) ??
        departmentGroups.find((g) => g.id === groupId) ??
        departmentGroups.find((g) => g.active) ??
        INITIAL_DEPARTMENT_GROUPS[0];
      const dept: DepartmentConfig = {
        id: `dept-${crypto.randomUUID().slice(0, 6)}`,
        name: cleanName,
        shortName:
          (typeof shortName === 'string' && shortName.trim()) || generateShortDeptName(cleanName),
        groupId: targetGroup.id,
        groupName: targetGroup.name,
        headcount: Math.max(1, Math.floor(Number(headcount) || 20)),
        active: true,
        mergedIntoId: null,
        mergedIntoName: null,
      };
      departments.push(dept);
      recordAudit(
        req.sessionProfile!,
        'ADD_DEPARTMENT',
        'departments',
        `${dept.name} (${dept.groupName})`,
        true,
      );
      res.status(201).json({ department: dept, departments });
    },
  );

  app.patch(
    '/api/admin/departments/:id',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_departments'),
    (req: AuthedRequest, res: Response) => {
      const dept = departments.find((d) => d.id === req.params.id);
      if (!dept) {
        res.status(404).json({ error: 'Department not found.' });
        return;
      }
      const oldName = dept.name;

      if (typeof req.body?.active === 'boolean') {
        dept.active = req.body.active;
        if (dept.active) {
          dept.mergedIntoId = null;
          dept.mergedIntoName = null;
        }
      }
      if (typeof req.body?.groupId === 'string' && req.body.groupId.trim()) {
        const grp = departmentGroups.find((g) => g.id === req.body.groupId);
        if (grp) {
          dept.groupId = grp.id;
          dept.groupName = grp.name;
        }
      }
      if (typeof req.body?.shortName === 'string' && req.body.shortName.trim()) {
        dept.shortName = req.body.shortName.trim().slice(0, 40);
      }
      if (typeof req.body?.headcount === 'number' && req.body.headcount >= 1) {
        dept.headcount = Math.floor(req.body.headcount);
      }
      if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
        const newName = req.body.name.trim().slice(0, 120);
        const dup = departments.find(
          (d) => d.id !== dept.id && d.name.trim().toLowerCase() === newName.toLowerCase(),
        );
        if (dup) {
          res.status(409).json({ error: `Another department named "${newName}" already exists. Use Merge instead.` });
          return;
        }
        if (newName !== oldName) {
          dept.name = newName;
          if (!req.body?.shortName) {
            dept.shortName = generateShortDeptName(newName);
          }
          propagateDepartmentRenameOrMerge(new Set([oldName]), newName);
        }
      }
      recordAudit(
        req.sessionProfile!,
        'UPDATE_DEPARTMENT',
        'departments',
        `${oldName === dept.name ? dept.name : `${oldName} -> ${dept.name}`} (${dept.groupName}, active=${dept.active})`,
        true,
      );
      res.json({
        department: dept,
        departments,
        users: Array.from(managedUsers.values()).map(toDirectoryItem),
      });
    },
  );

  app.post(
    '/api/admin/departments/merge',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_departments_merge'),
    (req: AuthedRequest, res: Response) => {
      const targetDepartmentId = String(req.body?.targetDepartmentId ?? '');
      const rawSources = Array.isArray(req.body?.sourceDepartmentIds)
        ? req.body.sourceDepartmentIds.map(String)
        : [];
      const sourceIds = Array.from(new Set(rawSources)).filter((id) => id && id !== targetDepartmentId);

      const target = departments.find((d) => d.id === targetDepartmentId);
      if (!target) {
        res.status(404).json({ error: 'Target department not found.' });
        return;
      }
      if (sourceIds.length === 0) {
        res.status(400).json({ error: 'Select at least one source department to merge into target.' });
        return;
      }

      const sourceNames = new Set<string>();
      for (const sid of sourceIds) {
        const src = departments.find((d) => d.id === sid);
        if (!src) continue;
        sourceNames.add(src.name);
        if (src.active) {
          target.headcount += src.headcount;
        }
        src.active = false;
        src.mergedIntoId = target.id;
        src.mergedIntoName = target.name;
      }
      if (sourceNames.size === 0) {
        res.status(404).json({ error: 'No matching source departments found.' });
        return;
      }
      target.active = true;
      target.mergedIntoId = null;
      target.mergedIntoName = null;

      propagateDepartmentRenameOrMerge(sourceNames, target.name);
      recordAudit(
        req.sessionProfile!,
        'MERGE_DEPARTMENTS',
        'departments',
        `Merged [${Array.from(sourceNames).join(', ')}] -> "${target.name}" (all users, scopes & responses preserved)`,
        true,
      );
      res.json({
        targetDepartment: target,
        departments,
        users: Array.from(managedUsers.values()).map(toDirectoryItem),
      });
    },
  );

  app.post(
    '/api/admin/department-requests/:id/review',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_department_requests'),
    (req: AuthedRequest, res: Response) => {
      const reqItem = departmentRequests.find((r) => r.id === req.params.id);
      if (!reqItem) {
        res.status(404).json({ error: 'Department request not found.' });
        return;
      }
      if (reqItem.status !== 'pending') {
        res.status(400).json({ error: 'This request has already been reviewed.' });
        return;
      }

      const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
      if (!decision) {
        res.status(400).json({ error: 'Decision must be "approve" or "reject".' });
        return;
      }
      const reviewerNote = typeof req.body?.reviewerNote === 'string' ? req.body.reviewerNote.trim().slice(0, 200) : null;
      const now = new Date().toISOString();

      if (decision === 'reject') {
        reqItem.status = 'rejected';
        reqItem.reviewerNote = reviewerNote;
        reqItem.resolvedAt = now;
        recordAudit(
          req.sessionProfile!,
          'REJECT_DEPARTMENT_REQUEST',
          'departments',
          `Rejected request "${reqItem.requestedName}" (${reqItem.groupName})`,
          true,
        );
        res.json({ request: reqItem, departments, departmentRequests });
        return;
      }

      const finalName =
        (typeof req.body?.finalName === 'string' && req.body.finalName.trim().slice(0, 120)) ||
        reqItem.requestedName;
      const requestedGroupId = typeof req.body?.groupId === 'string' ? req.body.groupId : reqItem.groupId;
      const targetGroup =
        departmentGroups.find((g) => g.id === requestedGroupId && g.active) ??
        departmentGroups.find((g) => g.id === requestedGroupId) ??
        departmentGroups.find((g) => g.active) ??
        INITIAL_DEPARTMENT_GROUPS[0];
      const headcount = Math.max(1, Math.floor(Number(req.body?.headcount) || 15));

      let dept = departments.find((d) => d.name.trim().toLowerCase() === finalName.toLowerCase());
      if (dept) {
        dept.active = true;
        dept.groupId = targetGroup.id;
        dept.groupName = targetGroup.name;
        dept.mergedIntoId = null;
        dept.mergedIntoName = null;
        if (typeof req.body?.shortName === 'string' && req.body.shortName.trim()) {
          dept.shortName = req.body.shortName.trim().slice(0, 40);
        }
      } else {
        dept = {
          id: `dept-${crypto.randomUUID().slice(0, 6)}`,
          name: finalName,
          shortName:
            (typeof req.body?.shortName === 'string' && req.body.shortName.trim().slice(0, 40)) ||
            generateShortDeptName(finalName),
          groupId: targetGroup.id,
          groupName: targetGroup.name,
          headcount,
          active: true,
          mergedIntoId: null,
          mergedIntoName: null,
        };
        departments.push(dept);
      }

      reqItem.status = 'approved';
      reqItem.groupId = targetGroup.id;
      reqItem.groupName = targetGroup.name;
      reqItem.resolvedDepartmentName = dept.name;
      reqItem.reviewerNote = reviewerNote;
      reqItem.resolvedAt = now;

      recordAudit(
        req.sessionProfile!,
        'APPROVE_DEPARTMENT_REQUEST',
        'departments',
        `Approved "${reqItem.requestedName}" as "${dept.name}" under ${dept.groupName}`,
        true,
      );
      res.json({ request: reqItem, department: dept, departments, departmentRequests });
    },
  );

  app.post(
    '/api/admin/departments/bulk-csv',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_departments_csv'),
    (req: AuthedRequest, res: Response) => {
      const csvText = String(req.body?.csvText ?? '');
      const replaceExisting = Boolean(req.body?.replaceExisting);
      const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) {
        res.status(400).json({ error: 'CSV must include a header row and at least one department row.' });
        return;
      }
      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const iName = headers.indexOf('name');
      const iShort = headers.indexOf('shortname');
      const iGroup = headers.indexOf('group') !== -1 ? headers.indexOf('group') : headers.indexOf('groupname');
      const iHc = headers.indexOf('headcount');
      const iActive = headers.indexOf('active');
      if (iName === -1) {
        res.status(400).json({ error: 'CSV header must include "name".' });
        return;
      }
      if (replaceExisting) departments.length = 0;
      let upsertedCount = 0;
      const errors: Array<{ row: number; error: string }> = [];
      for (let r = 1; r < lines.length; r++) {
        const cols = parseCsvLine(lines[r]);
        const name = (cols[iName] ?? '').trim();
        if (name.length < 2) {
          errors.push({ row: r + 1, error: 'Department name required (>=2 chars)' });
          continue;
        }
        const groupRaw = iGroup >= 0 ? (cols[iGroup] ?? '').trim() : '';
        const targetGroup =
          (groupRaw
            ? departmentGroups.find((g) => g.name.toLowerCase() === groupRaw.toLowerCase())
            : undefined) ??
          departmentGroups.find((g) => g.id === 'grp-support') ??
          departmentGroups[0];
        const shortName = (iShort >= 0 && cols[iShort]?.trim()) || generateShortDeptName(name);
        const headcount = Math.max(1, Math.floor(Number(iHc >= 0 ? cols[iHc] : 20) || 20));
        const active = iActive >= 0 ? cols[iActive].toLowerCase() !== 'false' : true;
        const existing = departments.find((d) => d.name.toLowerCase() === name.toLowerCase());
        if (existing) {
          existing.name = name;
          existing.shortName = shortName;
          existing.groupId = targetGroup.id;
          existing.groupName = targetGroup.name;
          existing.headcount = headcount;
          existing.active = active;
          if (active) {
            existing.mergedIntoId = null;
            existing.mergedIntoName = null;
          }
        } else {
          departments.push({
            id: `dept-${crypto.randomUUID().slice(0, 6)}`,
            name,
            shortName,
            groupId: targetGroup.id,
            groupName: targetGroup.name,
            headcount,
            active,
            mergedIntoId: null,
            mergedIntoName: null,
          });
        }
        upsertedCount += 1;
      }
      recordAudit(
        req.sessionProfile!,
        'BULK_UPLOAD_DEPARTMENTS_CSV',
        'departments',
        `Imported ${upsertedCount} departments (replace=${replaceExisting})`,
        true,
      );
      res.status(201).json({ upsertedCount, errors, departments });
    },
  );

  app.post(
    '/api/admin/sites',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_sites'),
    (req: AuthedRequest, res: Response) => {
      const { name, region, headcount, isPilot } = req.body ?? {};
      if (!name || typeof name !== 'string' || name.trim().length < 2) {
        res.status(400).json({ error: 'Site name is required.' });
        return;
      }
      if (!REGIONS.includes(region)) {
        res.status(400).json({ error: 'Valid region is required.' });
        return;
      }
      const siteItem: SiteConfig = {
        id: `site-${crypto.randomUUID().slice(0, 6)}`,
        name: name.trim(),
        region,
        headcount: Math.max(1, Math.floor(Number(headcount) || 40)),
        isPilot: Boolean(isPilot),
        active: true,
      };
      sites.push(siteItem);
      recordAudit(req.sessionProfile!, 'ADD_SITE', 'sites', `${siteItem.name} (${siteItem.region})`, true);
      res.status(201).json({ site: siteItem });
    },
  );

  app.patch(
    '/api/admin/sites/:id',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_sites'),
    (req: AuthedRequest, res: Response) => {
      const siteItem = sites.find((s) => s.id === req.params.id);
      if (!siteItem) {
        res.status(404).json({ error: 'Site not found.' });
        return;
      }
      if (typeof req.body?.active === 'boolean') siteItem.active = req.body.active;
      if (typeof req.body?.isPilot === 'boolean') siteItem.isPilot = req.body.isPilot;
      if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
        siteItem.name = req.body.name.trim();
      }
      if (REGIONS.includes(req.body?.region)) siteItem.region = req.body.region;
      if (typeof req.body?.headcount === 'number' && req.body.headcount >= 1) {
        siteItem.headcount = Math.floor(req.body.headcount);
      }
      recordAudit(req.sessionProfile!, 'UPDATE_SITE', 'sites', `${siteItem.name} (active=${siteItem.active})`, true);
      res.json({ site: siteItem });
    },
  );

  app.post(
    '/api/admin/sites/bulk-csv',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_sites_csv'),
    (req: AuthedRequest, res: Response) => {
      const csvText = String(req.body?.csvText ?? '');
      const replaceExisting = Boolean(req.body?.replaceExisting);
      const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) {
        res.status(400).json({ error: 'CSV must include a header row and at least one site row.' });
        return;
      }
      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const iName = headers.indexOf('name');
      const iReg = headers.indexOf('region');
      const iHc = headers.indexOf('headcount');
      const iPilot = headers.indexOf('ispilot');
      const iActive = headers.indexOf('active');
      if (iName === -1 || iReg === -1) {
        res.status(400).json({ error: 'CSV header must include "name" and "region".' });
        return;
      }
      if (replaceExisting) sites.length = 0;
      let upsertedCount = 0;
      const errors: Array<{ row: number; error: string }> = [];
      for (let r = 1; r < lines.length; r++) {
        const cols = parseCsvLine(lines[r]);
        const name = (cols[iName] ?? '').trim();
        const region = (cols[iReg] ?? '').trim() as Region;
        if (name.length < 2) {
          errors.push({ row: r + 1, error: 'Site name required' });
          continue;
        }
        if (!REGIONS.includes(region)) {
          errors.push({ row: r + 1, error: `Invalid region "${region}"` });
          continue;
        }
        const headcount = Math.max(1, Math.floor(Number(iHc >= 0 ? cols[iHc] : 40) || 40));
        const isPilot = iPilot >= 0 ? cols[iPilot].toLowerCase() === 'true' : false;
        const active = iActive >= 0 ? cols[iActive].toLowerCase() !== 'false' : true;
        const existing = sites.find((s) => s.name.toLowerCase() === name.toLowerCase());
        if (existing) {
          existing.name = name;
          existing.region = region;
          existing.headcount = headcount;
          existing.isPilot = isPilot;
          existing.active = active;
        } else {
          sites.push({
            id: `site-${crypto.randomUUID().slice(0, 6)}`,
            name,
            region,
            headcount,
            isPilot,
            active,
          });
        }
        upsertedCount += 1;
      }
      recordAudit(
        req.sessionProfile!,
        'BULK_UPLOAD_SITES_CSV',
        'sites',
        `Imported ${upsertedCount} sites (replace=${replaceExisting})`,
        true,
      );
      res.status(201).json({ upsertedCount, errors, sites });
    },
  );

  app.post(
    '/api/admin/projects',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_projects'),
    (req: AuthedRequest, res: Response) => {
      const { code, name, site, headcount, isPilot } = req.body ?? {};
      const siteObj = sites.find((s) => s.name === site);
      if (!siteObj || !name || typeof name !== 'string' || !code) {
        res.status(400).json({ error: 'Project code, name, and valid site are required.' });
        return;
      }
      const proj: ProjectConfig = {
        id: `PROJ-${crypto.randomUUID().slice(0, 5).toUpperCase()}`,
        code: String(code).trim().slice(0, 24),
        name: name.trim().slice(0, 120),
        site: siteObj.name,
        region: siteObj.region,
        headcount: Math.max(1, Math.floor(Number(headcount) || 50)),
        isPilot: Boolean(isPilot),
        active: true,
      };
      projects.push(proj);
      recordAudit(req.sessionProfile!, 'ADD_PROJECT', 'projects', `${proj.code} @ ${proj.site}`, true);
      res.status(201).json({ project: proj });
    },
  );

  app.patch(
    '/api/admin/projects/:id',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_projects'),
    (req: AuthedRequest, res: Response) => {
      const proj = projects.find((p) => p.id === req.params.id);
      if (!proj) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      if (typeof req.body?.active === 'boolean') proj.active = req.body.active;
      if (typeof req.body?.isPilot === 'boolean') proj.isPilot = req.body.isPilot;
      if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
        proj.name = req.body.name.trim().slice(0, 120);
      }
      if (typeof req.body?.headcount === 'number' && req.body.headcount >= 1) {
        proj.headcount = Math.floor(req.body.headcount);
      }
      recordAudit(req.sessionProfile!, 'UPDATE_PROJECT', 'projects', `${proj.code} (active=${proj.active})`, true);
      res.json({ project: proj });
    },
  );

  app.post(
    '/api/admin/projects/bulk-csv',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_projects_csv'),
    (req: AuthedRequest, res: Response) => {
      const csvText = String(req.body?.csvText ?? '');
      const replaceExisting = Boolean(req.body?.replaceExisting);
      const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) {
        res.status(400).json({ error: 'CSV must include a header row and at least one project row.' });
        return;
      }
      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const iCode = headers.indexOf('code');
      const iName = headers.indexOf('name');
      const iSite = headers.indexOf('site');
      const iHc = headers.indexOf('headcount');
      const iPilot = headers.indexOf('ispilot');
      const iActive = headers.indexOf('active');
      if (iCode === -1 || iName === -1 || iSite === -1) {
        res.status(400).json({ error: 'CSV header must include "code", "name", and "site".' });
        return;
      }
      if (replaceExisting) projects.length = 0;
      let upsertedCount = 0;
      const errors: Array<{ row: number; error: string }> = [];
      for (let r = 1; r < lines.length; r++) {
        const cols = parseCsvLine(lines[r]);
        const code = (cols[iCode] ?? '').trim().slice(0, 24);
        const name = (cols[iName] ?? '').trim().slice(0, 120);
        const siteName = (cols[iSite] ?? '').trim();
        const siteObj = sites.find((s) => s.name.toLowerCase() === siteName.toLowerCase());
        if (!code || !name || !siteObj) {
          errors.push({ row: r + 1, error: `Invalid code/name or unknown site "${siteName}"` });
          continue;
        }
        const headcount = Math.max(1, Math.floor(Number(iHc >= 0 ? cols[iHc] : 50) || 50));
        const isPilot = iPilot >= 0 ? cols[iPilot].toLowerCase() === 'true' : false;
        const active = iActive >= 0 ? cols[iActive].toLowerCase() !== 'false' : true;
        const existing = projects.find((p) => p.code.toLowerCase() === code.toLowerCase());
        if (existing) {
          existing.name = name;
          existing.site = siteObj.name;
          existing.region = siteObj.region;
          existing.headcount = headcount;
          existing.isPilot = isPilot;
          existing.active = active;
        } else {
          projects.push({
            id: `PROJ-${crypto.randomUUID().slice(0, 5).toUpperCase()}`,
            code,
            name,
            site: siteObj.name,
            region: siteObj.region,
            headcount,
            isPilot,
            active,
          });
        }
        upsertedCount += 1;
      }
      recordAudit(
        req.sessionProfile!,
        'BULK_UPLOAD_PROJECTS_CSV',
        'projects',
        `Imported ${upsertedCount} projects (replace=${replaceExisting})`,
        true,
      );
      res.status(201).json({ upsertedCount, errors, projects });
    },
  );

  app.post(
    '/api/admin/initiatives',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_initiatives'),
    (req: AuthedRequest, res: Response) => {
      const {
        title,
        category,
        launchDate,
        site,
        region,
        department,
        targetDimension,
        description,
      } = req.body ?? {};
      if (!title || typeof title !== 'string' || title.trim().length < 2) {
        res.status(400).json({ error: 'Initiative title is required.' });
        return;
      }
      if (typeof launchDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(launchDate)) {
        res.status(400).json({ error: 'Launch date must be in YYYY-MM-DD format.' });
        return;
      }
      const dim: DimensionKey = ALL_DIMENSIONS.includes(targetDimension)
        ? targetDimension
        : 'overallEngagement';
      const item: HRInitiative = {
        id: `init-${crypto.randomUUID().slice(0, 6)}`,
        title: title.trim().slice(0, 140),
        category: category === 'Org Event' ? 'Org Event' : 'HR Initiative',
        department: typeof department === 'string' && department.trim() ? department.trim() : 'All Departments',
        site: typeof site === 'string' && site.trim() ? site.trim() : 'All Sites',
        region: REGIONS.includes(region) ? region : 'All Regions',
        launchDate,
        launchMonth: launchDate.slice(0, 7),
        description: typeof description === 'string' ? description.trim().slice(0, 320) : '',
        targetDimension: dim,
      };
      initiatives.unshift(item);
      recordAudit(req.sessionProfile!, 'ADD_HR_INITIATIVE', 'initiatives', `${item.title} (${item.launchDate})`, true);
      res.status(201).json({ initiative: item, initiatives });
    },
  );

  app.delete(
    '/api/admin/initiatives/:id',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_initiatives'),
    (req: AuthedRequest, res: Response) => {
      const idx = initiatives.findIndex((i) => i.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Initiative not found.' });
        return;
      }
      const [removed] = initiatives.splice(idx, 1);
      recordAudit(req.sessionProfile!, 'DELETE_HR_INITIATIVE', 'initiatives', removed.title, true);
      res.json({ initiatives });
    },
  );

  app.post(
    '/api/admin/initiatives/bulk-csv',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_initiatives_csv'),
    (req: AuthedRequest, res: Response) => {
      const csvText = String(req.body?.csvText ?? '');
      const replaceExisting = Boolean(req.body?.replaceExisting);
      const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) {
        res.status(400).json({ error: 'CSV must include a header row and at least one initiative row.' });
        return;
      }
      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const iTitle = headers.indexOf('title');
      const iCat = headers.indexOf('category');
      const iDate = headers.indexOf('launchdate');
      const iSite = headers.indexOf('site');
      const iReg = headers.indexOf('region');
      const iDept = headers.indexOf('department');
      const iDim = headers.indexOf('targetdimension');
      const iDesc = headers.indexOf('description');
      if (iTitle === -1 || iDate === -1) {
        res.status(400).json({ error: 'CSV header must include "title" and "launchDate" (YYYY-MM-DD).' });
        return;
      }
      if (replaceExisting) initiatives.length = 0;
      let createdCount = 0;
      const errors: Array<{ row: number; error: string }> = [];
      for (let r = 1; r < lines.length; r++) {
        const cols = parseCsvLine(lines[r]);
        const title = (cols[iTitle] ?? '').trim().slice(0, 140);
        const launchDate = (cols[iDate] ?? '').trim();
        if (title.length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(launchDate)) {
          errors.push({ row: r + 1, error: 'Title and launchDate (YYYY-MM-DD) required' });
          continue;
        }
        const rawDim = (iDim >= 0 ? cols[iDim]?.trim() : '') as DimensionKey;
        const rawReg = iReg >= 0 ? cols[iReg]?.trim() : '';
        const item: HRInitiative = {
          id: `init-${crypto.randomUUID().slice(0, 6)}`,
          title,
          category: iCat >= 0 && cols[iCat]?.trim() === 'Org Event' ? 'Org Event' : 'HR Initiative',
          department: (iDept >= 0 && cols[iDept]?.trim()) || 'All Departments',
          site: (iSite >= 0 && cols[iSite]?.trim()) || 'All Sites',
          region: REGIONS.includes(rawReg as Region) ? (rawReg as Region) : 'All Regions',
          launchDate,
          launchMonth: launchDate.slice(0, 7),
          description: (iDesc >= 0 && cols[iDesc]?.trim().slice(0, 320)) || '',
          targetDimension: ALL_DIMENSIONS.includes(rawDim) ? rawDim : 'overallEngagement',
        };
        initiatives.unshift(item);
        createdCount += 1;
      }
      recordAudit(
        req.sessionProfile!,
        'BULK_UPLOAD_INITIATIVES_CSV',
        'initiatives',
        `Imported ${createdCount} HR initiatives`,
        true,
      );
      res.status(201).json({ createdCount, errors, initiatives });
    },
  );

  app.post(
    '/api/admin/job-roles',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_job_roles'),
    (req: AuthedRequest, res: Response) => {
      const name = String(req.body?.name ?? '').trim().slice(0, 64);
      if (name.length < 2) {
        res.status(400).json({ error: 'Job role title is required.' });
        return;
      }
      if (jobRoles.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
        res.status(409).json({ error: 'Job role already exists.' });
        return;
      }
      const role: JobRoleConfig = {
        id: `role-${crypto.randomUUID().slice(0, 6)}`,
        name,
        active: true,
      };
      jobRoles.push(role);
      recordAudit(req.sessionProfile!, 'ADD_JOB_ROLE', 'job_roles', role.name, true);
      res.status(201).json({ jobRole: role });
    },
  );

  app.patch(
    '/api/admin/job-roles/:id',
    authenticateRequest,
    requireAdminCapability('manageOrgStructure', 'admin_job_roles'),
    (req: AuthedRequest, res: Response) => {
      const role = jobRoles.find((r) => r.id === req.params.id);
      if (!role) {
        res.status(404).json({ error: 'Job role not found.' });
        return;
      }
      if (typeof req.body?.active === 'boolean') role.active = req.body.active;
      recordAudit(req.sessionProfile!, 'UPDATE_JOB_ROLE', 'job_roles', `${role.name} (active=${role.active})`, true);
      res.json({ jobRole: role });
    },
  );

  // Survey Settings: Questions, Cycles, Languages, Reminders
  app.patch(
    '/api/admin/survey-settings',
    authenticateRequest,
    requireAdminCapability('manageSurveySettings', 'admin_survey_settings'),
    (req: AuthedRequest, res: Response) => {
      const {
        surveyQuestions: nextQ,
        surveyCycles: nextCycles,
        enabledLanguages: nextLangs,
        reminderConfig: nextRem,
      } = req.body ?? {};

      if (Array.isArray(nextQ)) {
        for (const item of nextQ) {
          const existingQ = surveyQuestions.find((q) => q.id === item?.id);
          if (existingQ) {
            if (typeof item.label === 'string' && item.label.trim()) {
              existingQ.label = item.label.trim().slice(0, 120);
            }
            if (typeof item.prompt === 'string' && item.prompt.trim()) {
              existingQ.prompt = item.prompt.trim().slice(0, 260);
            }
            if (typeof item.active === 'boolean') {
              existingQ.active = item.active;
            }
          }
        }
        if (!surveyQuestions.some((q) => q.active)) {
          surveyQuestions[surveyQuestions.length - 1].active = true;
        }
      }

      if (Array.isArray(nextCycles)) {
        const sanitized: SurveyCycleConfig[] = [];
        for (const c of nextCycles) {
          if (c && typeof c.name === 'string' && c.name.trim()) {
            sanitized.push({
              id: typeof c.id === 'string' && c.id ? c.id : `cycle-${crypto.randomUUID().slice(0, 6)}`,
              name: c.name.trim().slice(0, 100),
              cadence: c.cadence === 'weekly' ? 'weekly' : 'monthly',
              startDate:
                typeof c.startDate === 'string' && c.startDate
                  ? c.startDate
                  : new Date().toISOString().slice(0, 10),
              endDate:
                typeof c.endDate === 'string' && c.endDate
                  ? c.endDate
                  : new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
              active: Boolean(c.active),
            });
          }
        }
        if (sanitized.length > 0) {
          surveyCycles.length = 0;
          surveyCycles.push(...sanitized);
        }
      }

      if (Array.isArray(nextLangs)) {
        const valid = nextLangs.filter((code): code is SupportedLanguage =>
          LANGUAGES.some((l) => l.code === code),
        );
        if (valid.length > 0) {
          enabledLanguages = Array.from(new Set(valid));
        }
      }

      if (nextRem && typeof nextRem === 'object') {
        reminderConfig = {
          enabled: typeof nextRem.enabled === 'boolean' ? nextRem.enabled : reminderConfig.enabled,
          cadence: nextRem.cadence === 'monthly' ? 'monthly' : 'weekly',
          scheduleLabel:
            typeof nextRem.scheduleLabel === 'string' && nextRem.scheduleLabel.trim()
              ? nextRem.scheduleLabel.trim().slice(0, 120)
              : reminderConfig.scheduleLabel,
          channelNotice:
            typeof nextRem.channelNotice === 'string' && nextRem.channelNotice.trim()
              ? nextRem.channelNotice.trim().slice(0, 160)
              : reminderConfig.channelNotice,
          messageTemplate:
            typeof nextRem.messageTemplate === 'string' && nextRem.messageTemplate.trim()
              ? nextRem.messageTemplate.trim().slice(0, 320)
              : reminderConfig.messageTemplate,
        };
      }

      recordAudit(
        req.sessionProfile!,
        'UPDATE_SURVEY_SETTINGS',
        'survey_settings',
        `Active Q=${surveyQuestions.filter((q) => q.active).length}, Langs=${enabledLanguages.length}, Reminders=${reminderConfig.enabled}`,
        true,
      );
      res.json({
        surveyQuestions,
        surveyCycles,
        enabledLanguages,
        reminderConfig,
      });
    },
  );

  // Global Minimum Group Size Threshold (1–100, Super Admin ONLY) & Timeouts
  app.patch(
    '/api/admin/settings',
    authenticateRequest,
    requirePolicy(canManageAdmin, 'admin_settings'),
    (req: AuthedRequest, res: Response) => {
      const actor = req.sessionProfile!;
      const { minGroupSize, sessionTimeoutMinutes: sTm, sharedDeviceTimeoutSeconds: sdTm } = req.body ?? {};
      const previousMinGroup = minGroupSizeFloor;
      let minGroupChanged = false;

      if (minGroupSize !== undefined) {
        if (actor.accessLevel !== 'super_admin') {
          recordAudit(
            actor,
            'UPDATE_MIN_GROUP_SIZE',
            'org_settings',
            `Denied attempt to change minGroupSize (${previousMinGroup} -> ${minGroupSize})`,
            false,
            'Only Super Admin can change minimum group size.',
          );
          res.status(403).json({ error: 'Only the Super Admin can change the minimum group size threshold.' });
          return;
        }
        const num = Number(minGroupSize);
        if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1 || num > 100) {
          res.status(400).json({
            error: 'Minimum group size threshold must be a whole number from 1 to 100.',
          });
          return;
        }
        minGroupSizeFloor = num;
        minGroupChanged = minGroupSizeFloor !== previousMinGroup;
      }

      if (sTm !== undefined || sdTm !== undefined) {
        if (!hasAdminRight(actor, 'manageOrgStructure') && !hasAdminRight(actor, 'raiseMinGroupSize')) {
          res.status(403).json({ error: 'Missing permission to update session timeouts.' });
          return;
        }
        if (typeof sTm === 'number' && sTm >= 5 && sTm <= 120) {
          sessionTimeoutMinutes = Math.floor(sTm);
        }
        if (typeof sdTm === 'number' && sdTm >= 30 && sdTm <= 600) {
          sharedDeviceTimeoutSeconds = Math.floor(sdTm);
        }
      }

      recordAudit(
        actor,
        minGroupChanged ? 'UPDATE_MIN_GROUP_SIZE' : 'UPDATE_PRIVACY_SETTINGS',
        'org_settings',
        minGroupChanged
          ? `minGroupSize: ${previousMinGroup} -> ${minGroupSizeFloor} (comments floor >= 5), idle=${sessionTimeoutMinutes}m, shared=${sharedDeviceTimeoutSeconds}s`
          : `k>=${minGroupSizeFloor} (comments floor >= 5), idle=${sessionTimeoutMinutes}m, shared=${sharedDeviceTimeoutSeconds}s`,
        true,
      );
      res.json({
        minGroupSizeFloor,
        sessionTimeoutMinutes,
        sharedDeviceTimeoutSeconds,
      });
    },
  );

  // Super Admin ONLY: Security Settings (Per-Role Authenticator / MFA Policy)
  app.get(
    '/api/admin/security-settings',
    authenticateRequest,
    requirePolicy((level) => level === 'super_admin', 'security_settings'),
    (_req: AuthedRequest, res: Response) => {
      const superAdminEnrolledCount = Array.from(managedUsers.values()).filter(
        (u) => u.accessLevel === 'super_admin' && u.totpEnabled,
      ).length;
      res.json({
        mfaPolicy: { ...mfaPolicy },
        sessionTimeoutMinutes,
        sharedDeviceTimeoutSeconds,
        minGroupSizeFloor,
        passwordPolicy: {
          employeeMinLength: 8,
          privilegedMinLength: 12,
          mustChangeOnFirstLogin: true,
        },
        lockoutPolicy: {
          maxFailedAttempts: LOCKOUT_MAX_ATTEMPTS,
          durationMinutes: Math.round(LOCKOUT_DURATION_MS / 60000),
        },
        superAdminEnrolledCount,
        updatedAt: mfaPolicyUpdatedAt,
      });
    },
  );

  app.patch(
    '/api/admin/security-settings',
    authenticateRequest,
    requirePolicy((level) => level === 'super_admin', 'security_settings'),
    (req: AuthedRequest, res: Response) => {
      const actor = req.sessionProfile!;
      const rawPolicy = req.body?.mfaPolicy;
      if (!rawPolicy || typeof rawPolicy !== 'object') {
        res.status(400).json({ error: 'Valid mfaPolicy object is required.' });
        return;
      }

      const allowedKeys: Array<keyof MfaPolicy> = [
        'superAdmin',
        'otherAdmins',
        'hr',
        'leadership',
        'auditor',
      ];
      const labels: Record<keyof MfaPolicy, string> = {
        superAdmin: 'Super Admin',
        otherAdmins: 'Other Admins',
        hr: 'HR',
        leadership: 'Leadership',
        auditor: 'Auditor',
      };

      const changes: string[] = [];
      let newlyEnabledSuperAdmin = false;
      let clearedSuperAdminEnrollments = 0;

      for (const key of allowedKeys) {
        if (rawPolicy[key] === undefined) continue;
        if (typeof rawPolicy[key] !== 'boolean') {
          res.status(400).json({ error: `Field "${key}" must be a boolean.` });
          return;
        }
        const prev = mfaPolicy[key];
        const next = rawPolicy[key] as boolean;
        if (prev !== next) {
          mfaPolicy[key] = next;
          changes.push(`${labels[key]}: ${prev ? 'Required' : 'Not required'} -> ${next ? 'Required' : 'Not required'}`);
          if (key === 'superAdmin' && next) {
            newlyEnabledSuperAdmin = true;
          }
          if (key === 'superAdmin' && !next) {
            for (const u of managedUsers.values()) {
              if (u.accessLevel === 'super_admin' && (u.totpEnabled || u.totpSecretEnc || u.totpPendingSecretEnc)) {
                u.totpEnabled = false;
                u.totpSecretEnc = null;
                u.totpPendingSecretEnc = null;
                u.updatedAt = new Date().toISOString();
                clearedSuperAdminEnrollments += 1;
              }
            }
          }
        }
      }

      if (changes.length > 0) {
        mfaPolicyUpdatedAt = new Date().toISOString();
        const extra =
          clearedSuperAdminEnrollments > 0
            ? `; cleared ${clearedSuperAdminEnrollments} Super Admin authenticator enrollment(s)`
            : '';
        recordAudit(
          actor,
          'UPDATE_SECURITY_MFA_POLICY',
          'security_settings',
          `${changes.join(', ')}${extra}`,
          true,
        );
      }

      const superAdminEnrolledCount = Array.from(managedUsers.values()).filter(
        (u) => u.accessLevel === 'super_admin' && u.totpEnabled,
      ).length;
      res.json({
        mfaPolicy: { ...mfaPolicy },
        changes,
        clearedSuperAdminEnrollments,
        reauthRequired: newlyEnabledSuperAdmin && !actor.totpVerified,
        superAdminEnrolledCount,
        updatedAt: mfaPolicyUpdatedAt,
      });
    },
  );

  app.post(
    '/api/refresh/config',
    authenticateRequest,
    requirePolicy(
      (level, profile) =>
        level === 'hr_analyst' ||
        level === 'super_admin' ||
        (level === 'admin' && hasAdminRight(profile, 'manageOrgStructure')),
      'scheduled_refresh',
    ),
    (req: AuthedRequest, res: Response) => {
      const { enabled, intervalLabel } = req.body ?? {};
      if (typeof enabled === 'boolean') refreshState.enabled = enabled;
      if (intervalLabel === 'Hourly' || intervalLabel === 'Daily' || intervalLabel === 'Weekly') {
        refreshState.intervalLabel = intervalLabel;
        refreshState.intervalMs =
          intervalLabel === 'Hourly'
            ? 3600000
            : intervalLabel === 'Daily'
            ? 86400000
            : 604800000;
      }
      refreshState.nextRefreshAt = new Date(Date.now() + refreshState.intervalMs).toISOString();
      rescheduleRefreshTimer();
      res.json({ refreshState });
    },
  );

  app.post(
    '/api/refresh/run',
    authenticateRequest,
    requirePolicy(
      (level, profile) =>
        level === 'hr_analyst' ||
        level === 'super_admin' ||
        (level === 'admin' && hasAdminRight(profile, 'manageOrgStructure')),
      'scheduled_refresh',
    ),
    (_req: AuthedRequest, res: Response) => {
      runAnalyticsRefresh();
      res.json({ refreshState });
    },
  );

  // Auditor, Super Admin, & Authorized Admin Logs
  app.get(
    '/api/audit-logs',
    authenticateRequest,
    requirePolicy(
      (level, profile) => canViewAuditLogs(level, profile.adminRights),
      'audit_logs',
    ),
    (req: AuthedRequest, res: Response) => {
      const profile = req.sessionProfile!;
      recordAudit(profile, 'VIEW_AUDIT_LOGS', 'audit_logs', 'Inspected access & governance trail', true);
      res.json({
        logs: auditLogs,
        complianceChecks: [
          {
            control: 'Employee-Code Password Hashing & Lockout',
            status: 'Enforced',
            detail: 'Salted scrypt hashes (no plaintext), 8/12-char min lengths, 5-failure 15m lock',
          },
          {
            control: 'RFC 6238 Authenticator App MFA',
            status: 'Active',
            detail: 'TOTP verification required for Admin, Super Admin, HR, Auditor & leadership',
          },
          {
            control: 'Minimum Group Threshold & Comment Protection',
            status: 'Enforced',
            detail: `k >= ${minGroupSizeFloor} for aggregates (small samples < 5 labeled); free-text comments withheld below 5 responses`,
          },
          {
            control: 'Immutable Anonymous Survey Responses',
            status: 'Verified',
            detail: 'HTTP 405 & Firestore deny-all prevent post-submission edits or identity linkage',
          },
          {
            control: 'Blind HR Validation Metadata Stripping',
            status: 'Enforced',
            detail: 'Site, region, department, project, and date stripped from validation payloads',
          },
          {
            control: 'Standard Admin & Auditor Zero-Response Barrier',
            status: 'Enforced',
            detail: 'HTTP 403 and Firestore Rules block Limited Admin & Auditor from response analytics',
          },
        ],
      });
    },
  );

  return app;
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isDirectRun) {
  (async () => {
    const app = await createServerApp();
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        plugins: [
          {
            name: 'disable-hmr-client-ws',
            enforce: 'post',
            transform(code, id) {
              if (id.replace(/\\/g, '/').endsWith('/vite/dist/client/client.mjs')) {
                const patched = code.replace(
                  /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                  'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });',
                );
                if (patched !== code) {
                  return { code: patched, map: null };
                }
              }
            },
          },
        ],
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false,
          watch: null,
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        const indexHtml = path.join(distDir, 'index.html');
        if (fs.existsSync(indexHtml)) {
          res.sendFile(indexHtml);
        } else {
          res.status(404).send('Build not found.');
        }
      });
    }

    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Pulse360 EPC server listening on http://localhost:${PORT}`);
    });
  })();
}
