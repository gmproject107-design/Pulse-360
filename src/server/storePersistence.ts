import fs from 'node:fs';
import path from 'node:path';
import type {
  AccessLevel,
  AccessScope,
  AdminRights,
  AuditLogEntry,
  Cadence,
  DepartmentChangeRequest,
  DepartmentConfig,
  DepartmentGroupConfig,
  EncryptedCommentPayload,
  HRActionItem,
  HRInitiative,
  JobRoleConfig,
  MfaPolicy,
  PilotFeedbackRecord,
  ProjectConfig,
  ReminderConfig,
  SiteConfig,
  SupportedLanguage,
  SurveyCycleConfig,
  SurveyQuestionConfig,
  SurveyRecord,
  UrgentSafetyEscalation,
} from '../shared/types.ts';

export interface ServerManagedUser {
  uid: string;
  employeeCode: string;
  internalAuthEmail: string;
  displayLabel: string;
  department?: string;
  site?: string;
  jobRole: string;
  accessLevel: AccessLevel;
  scope: AccessScope;
  adminRights: AdminRights | null;
  active: boolean;
  passwordHash: string | null;
  passwordInitialized: boolean;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  totpPendingSecretEnc: EncryptedCommentPayload | null;
  totpSecretEnc: EncryptedCommentPayload | null;
  failedLoginAttempts: number;
  lockedUntil: number | null;
  tokenVersion: number;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface PersistedParticipationReceipt {
  receiptHash: string;
  cadence: Cadence;
  periodKey: string;
  recordedDay: string;
}

export interface PersistedStoreSnapshot {
  version: 2 | 3 | 4;
  superAdminInitialized: boolean;
  minGroupSizeFloor: number;
  sessionTimeoutMinutes: number;
  sharedDeviceTimeoutSeconds: number;
  mfaPolicy?: Partial<MfaPolicy>;
  superAdminMfaClearedV1Applied?: boolean;
  minGroupSizeOneV1Applied?: boolean;
  preloadedDeptGroupsV1Applied?: boolean;
  departmentGroups?: DepartmentGroupConfig[];
  departments: DepartmentConfig[];
  departmentRequests?: DepartmentChangeRequest[];
  sites: SiteConfig[];
  projects: ProjectConfig[];
  jobRoles: JobRoleConfig[];
  surveyQuestions: SurveyQuestionConfig[];
  surveyCycles: SurveyCycleConfig[];
  enabledLanguages: SupportedLanguage[];
  reminderConfig: ReminderConfig;
  users: ServerManagedUser[];
  records?: SurveyRecord[];
  initiatives?: HRInitiative[];
  participationReceipts?: PersistedParticipationReceipt[];
  auditLogs: AuditLogEntry[];
  actions: HRActionItem[];
  pilotFeedback: PilotFeedbackRecord[];
  acknowledgedAlertIds: string[];
  urgentEscalations: UrgentSafetyEscalation[];
}

const DEFAULT_STORE_PATH = path.resolve(process.cwd(), '.data', 'pulse360-store.json');

export function loadPersistedStore(filePath = DEFAULT_STORE_PATH): PersistedStoreSnapshot | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as PersistedStoreSnapshot;
    if (!parsed || (parsed.version !== 2 && parsed.version !== 3 && parsed.version !== 4)) return null;
    return {
      ...parsed,
      departmentGroups: Array.isArray(parsed.departmentGroups) ? parsed.departmentGroups : undefined,
      departmentRequests: Array.isArray(parsed.departmentRequests) ? parsed.departmentRequests : [],
      records: Array.isArray(parsed.records) ? parsed.records : [],
      initiatives: Array.isArray(parsed.initiatives) ? parsed.initiatives : [],
      participationReceipts: Array.isArray(parsed.participationReceipts)
        ? parsed.participationReceipts
        : [],
    };
  } catch (err) {
    console.warn('[Pulse360] Failed to read persisted store:', err);
    return null;
  }
}

export function savePersistedStore(
  snapshot: PersistedStoreSnapshot,
  filePath = DEFAULT_STORE_PATH,
): void {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(filePath, JSON.stringify(snapshot, null, 2), { mode: 0o600 });
  } catch (err) {
    console.warn('[Pulse360] Failed to persist store:', err);
  }
}
