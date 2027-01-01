import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  FolderPlus,
  GitMerge,
  Inbox,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
  UserPlus,
  UserX,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type { AdminOverviewPayload, PublicOrgPayload } from '../lib/api';
import {
  adminBulkUploadDepartmentsCsv,
  adminBulkUploadInitiativesCsv,
  adminBulkUploadProjectsCsv,
  adminBulkUploadSitesCsv,
  adminBulkUploadUsersCsv,
  adminCreateDepartment,
  adminCreateDepartmentGroup,
  adminCreateInitiative,
  adminCreateJobRole,
  adminCreateProject,
  adminCreateSite,
  adminCreateUser,
  adminDeleteInitiative,
  adminForceLogoutUser,
  adminMergeDepartmentGroups,
  adminMergeDepartments,
  adminResetUserPassword,
  adminResetUserTotp,
  adminReviewDepartmentRequest,
  adminUpdateDepartment,
  adminUpdateDepartmentGroup,
  adminUpdateJobRole,
  adminUpdateProject,
  adminUpdateSettings,
  adminUpdateSite,
  adminUpdateSurveySettings,
  adminUpdateUser,
  fetchAdminOverview,
} from '../lib/api';
import {
  ACCESS_LEVEL_LABELS,
  DEFAULT_LIMITED_ADMIN_RIGHTS,
  hasAdminRight,
  minPasswordLengthForRole,
  requiresAuthenticatorApp,
} from '../server/accessControl';
import { SHORT_DIMENSION_LABELS } from '../server/orgData';
import type {
  AccessLevel,
  AccessScope,
  AdminRights,
  DepartmentChangeRequest,
  DepartmentConfig,
  DepartmentGroupConfig,
  DimensionKey,
  Region,
  ReminderConfig,
  SupportedLanguage,
  SurveyCycleConfig,
  SurveyQuestionConfig,
  UserDirectoryItem,
  UserSessionProfile,
} from '../shared/types';
import { SearchableDepartmentSelect } from './SearchableDepartmentSelect';

interface Props {
  org: PublicOrgPayload;
  profile: UserSessionProfile;
  onOrgUpdated: () => void;
}

type AdminTab = 'users' | 'create_user' | 'bulk_csv' | 'org' | 'initiatives' | 'survey_settings';

type ConfirmModalState =
  | { kind: 'deactivate'; user: UserDirectoryItem; nextActive: boolean }
  | { kind: 'reset_totp'; user: UserDirectoryItem }
  | { kind: 'force_logout'; user: UserDirectoryItem }
  | {
      kind: 'access_change';
      user: UserDirectoryItem;
      draft: {
        displayLabel: string;
        department: string;
        site: string;
        jobRole: string;
        accessLevel: AccessLevel;
        scope: AccessScope;
        adminRights: AdminRights | null;
      };
    };

const EMPTY_SCOPE: AccessScope = {
  assignedSites: [],
  assignedDepartments: [],
  assignedProjects: [],
  assignedRegions: [],
};

const ADMIN_RIGHT_LABELS: Array<{ key: keyof AdminRights; label: string }> = [
  { key: 'manageUsers', label: 'Create, edit & deactivate users' },
  { key: 'resetPasswordsAndMfa', label: 'Reset passwords, reset authenticator & force logout' },
  { key: 'assignAccessAndScope', label: 'Assign & modify access levels and scopes' },
  { key: 'manageOrgStructure', label: 'Manage departments, sites, projects & job roles' },
  { key: 'manageSurveySettings', label: 'Manage survey questions, cycles, languages & reminders' },
  { key: 'raiseMinGroupSize', label: 'Manage session timeout settings (min group size is Super Admin only)' },
  { key: 'viewAuditLogs', label: 'View immutable audit logs' },
];

export const AdminScreen: React.FC<Props> = ({ org, profile, onOrgUpdated }) => {
  const [tab, setTab] = useState<AdminTab>('users');
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // User list search & filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterAccess, setFilterAccess] = useState<AccessLevel | 'all'>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'inactive' | 'locked'>('all');

  // Edit Profile, Access & Scope Drawer/Modal
  const [editingUser, setEditingUser] = useState<UserDirectoryItem | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editSite, setEditSite] = useState('');
  const [editJobRole, setEditJobRole] = useState('');
  const [editAccess, setEditAccess] = useState<AccessLevel>('employee_worker');
  const [editScope, setEditScope] = useState<AccessScope>(EMPTY_SCOPE);
  const [editRights, setEditRights] = useState<AdminRights>({ ...DEFAULT_LIMITED_ADMIN_RIGHTS });
  const [editDeptScopeSearch, setEditDeptScopeSearch] = useState('');

  // Reset Password Modal
  const [resetPassUser, setResetPassUser] = useState<UserDirectoryItem | null>(null);
  const [tempResetPassword, setTempResetPassword] = useState('');

  // Explicit Confirmation Modal
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState | null>(null);

  // Create Single User State
  const defaultActiveDept =
    org.departments.find((d) => d.active)?.name ?? org.departments[0]?.name ?? 'Construction';
  const defaultActiveSite =
    org.sites.find((s) => s.active)?.name ?? org.sites[0]?.name ?? 'Mumbai Head Office';
  const [newCode, setNewCode] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newDepartment, setNewDepartment] = useState(defaultActiveDept);
  const [newSite, setNewSite] = useState(defaultActiveSite);
  const [newRole, setNewRole] = useState(org.jobRoles[0] ?? 'Engineer');
  const [newLevel, setNewLevel] = useState<AccessLevel>('employee_worker');
  const [newTempPass, setNewTempPass] = useState('');
  const [newScope, setNewScope] = useState<AccessScope>(EMPTY_SCOPE);
  const [newDeptScopeSearch, setNewDeptScopeSearch] = useState('');
  const [newAdminRights, setNewAdminRights] = useState<AdminRights>({ ...DEFAULT_LIMITED_ADMIN_RIGHTS });

  // Bulk CSV State (header-only template; zero synthetic users)
  const [csvText, setCsvText] = useState(
    'employeeCode,displayLabel,department,site,jobRole,accessLevel,temporaryPassword,sites,departments,projects,regions\n',
  );
  const [csvResult, setCsvResult] = useState<{
    createdCount: number;
    errors: Array<{ row: number; employeeCode: string; error: string }>;
  } | null>(null);

  // Org & Threshold State
  const [minGroup, setMinGroup] = useState(10);
  const [sessionMin, setSessionMin] = useState(20);
  const [sharedSec, setSharedSec] = useState(90);
  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroup, setEditingGroup] = useState<DepartmentGroupConfig | null>(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [mergingGroup, setMergingGroup] = useState<DepartmentGroupConfig | null>(null);
  const [mergeGroupTargetId, setMergeGroupTargetId] = useState('');

  const [newDeptName, setNewDeptName] = useState('');
  const [newDeptShortName, setNewDeptShortName] = useState('');
  const [newDeptGroupId, setNewDeptGroupId] = useState(
    org.departmentGroups?.[0]?.id ?? 'grp-engineering',
  );
  const [newDeptHc, setNewDeptHc] = useState(25);
  const [deptFilterText, setDeptFilterText] = useState('');
  const [deptGroupFilter, setDeptGroupFilter] = useState('all');
  const [showInactiveDepts, setShowInactiveDepts] = useState(false);

  const [editingDept, setEditingDept] = useState<DepartmentConfig | null>(null);
  const [editDeptNameVal, setEditDeptNameVal] = useState('');
  const [editDeptShortVal, setEditDeptShortVal] = useState('');
  const [editDeptGroupVal, setEditDeptGroupVal] = useState('');
  const [editDeptHcVal, setEditDeptHcVal] = useState(25);

  const [mergingDept, setMergingDept] = useState<DepartmentConfig | null>(null);
  const [mergeDeptTargetId, setMergeDeptTargetId] = useState('');

  const [reqReviewDrafts, setReqReviewDrafts] = useState<
    Record<string, { name: string; shortName: string; groupId: string; headcount: number; note: string }>
  >({});

  const [newSiteName, setNewSiteName] = useState('');
  const [newSiteReg, setNewSiteReg] = useState<Region>('West');
  const [newSiteHc, setNewSiteHc] = useState(60);
  const [newProjCode, setNewProjCode] = useState('');
  const [newProjName, setNewProjName] = useState('');
  const [newProjSite, setNewProjSite] = useState(org.sites[0]?.name ?? 'Mumbai Head Office');
  const [newProjHc, setNewProjHc] = useState(50);
  const [newJobRoleName, setNewJobRoleName] = useState('');

  // Org CSV Bulk Import States
  const [orgCsvKind, setOrgCsvKind] = useState<'sites' | 'departments' | 'projects'>('sites');
  const [orgCsvText, setOrgCsvText] = useState('name,region,headcount,isPilot\n');
  const [orgCsvReplace, setOrgCsvReplace] = useState(false);

  // HR Initiatives & Org Events State
  const [initTitle, setInitTitle] = useState('');
  const [initCategory, setInitCategory] = useState<'HR Initiative' | 'Org Event'>('HR Initiative');
  const [initLaunchDate, setInitLaunchDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [initSite, setInitSite] = useState('All Sites');
  const [initRegion, setInitRegion] = useState<Region | 'All Regions'>('All Regions');
  const [initDept, setInitDept] = useState('All Departments');
  const [initDim, setInitDim] = useState<DimensionKey>('welfareFacilities');
  const [initDesc, setInitDesc] = useState('');
  const [initCsvText, setInitCsvText] = useState(
    'title,category,launchDate,site,region,department,targetDimension,description\n',
  );
  const [initCsvReplace, setInitCsvReplace] = useState(false);

  // Survey Settings State
  const [questions, setQuestions] = useState<SurveyQuestionConfig[]>([]);
  const [cycles, setCycles] = useState<SurveyCycleConfig[]>([]);
  const [enabledLangs, setEnabledLangs] = useState<SupportedLanguage[]>([]);
  const [reminderCfg, setReminderCfg] = useState<ReminderConfig | null>(null);
  const [newCycleName, setNewCycleName] = useState('');
  const [newCycleCadence, setNewCycleCadence] = useState<'weekly' | 'monthly'>('monthly');

  const isSuperAdmin = profile.accessLevel === 'super_admin';
  const canManageUsers = hasAdminRight(profile, 'manageUsers');
  const canResetMfa = hasAdminRight(profile, 'resetPasswordsAndMfa');
  const canAssignScope = hasAdminRight(profile, 'assignAccessAndScope');
  const canManageOrg = hasAdminRight(profile, 'manageOrgStructure');
  const canManageSurvey = hasAdminRight(profile, 'manageSurveySettings');
  const canRaiseK = hasAdminRight(profile, 'raiseMinGroupSize');

  const load = () => {
    fetchAdminOverview()
      .then((res) => {
        setOverview(res);
        setMinGroup(res.settings.minGroupSizeFloor);
        setSessionMin(res.settings.sessionTimeoutMinutes);
        setSharedSec(res.settings.sharedDeviceTimeoutSeconds);
        setQuestions(res.surveyQuestions);
        setCycles(res.surveyCycles);
        setEnabledLangs(res.enabledLanguages);
        setReminderCfg(res.reminderConfig);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Admin access required.'));
  };

  useEffect(() => {
    load();
  }, []);

  const orderedGroups = useMemo(
    () =>
      (overview?.departmentGroups ?? org.departmentGroups ?? [])
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [overview?.departmentGroups, org.departmentGroups],
  );

  const activeDepartmentsList = useMemo(
    () => (overview?.departments ?? org.departments).filter((d) => d.active),
    [overview?.departments, org.departments],
  );

  const pendingDeptRequests = useMemo(
    () => (overview?.departmentRequests ?? []).filter((r) => r.status === 'pending'),
    [overview?.departmentRequests],
  );

  const filteredUsers = useMemo(() => {
    if (!overview) return [];
    const q = searchQuery.trim().toLowerCase();
    return overview.users.filter((u) => {
      if (filterAccess !== 'all' && u.accessLevel !== filterAccess) return false;
      if (filterStatus === 'active' && !u.active) return false;
      if (filterStatus === 'inactive' && u.active) return false;
      if (filterStatus === 'locked' && !(u.lockedUntil && Date.now() < u.lockedUntil)) return false;
      if (!q) return true;
      return (
        u.employeeCode.toLowerCase().includes(q) ||
        u.displayLabel.toLowerCase().includes(q) ||
        u.jobRole.toLowerCase().includes(q) ||
        (u.department ?? '').toLowerCase().includes(q) ||
        (u.site ?? '').toLowerCase().includes(q)
      );
    });
  }, [overview, searchQuery, filterAccess, filterStatus]);

  const openEditUser = (u: UserDirectoryItem) => {
    setEditingUser(u);
    setEditLabel(u.displayLabel);
    setEditDepartment(
      u.department ||
        activeDepartmentsList[0]?.name ||
        overview?.departments[0]?.name ||
        'Construction',
    );
    setEditSite(u.site || overview?.sites.find((s) => s.active)?.name || 'Mumbai Head Office');
    setEditJobRole(u.jobRole);
    setEditAccess(u.accessLevel);
    setEditScope({
      assignedSites: [...u.scope.assignedSites],
      assignedDepartments: [...u.scope.assignedDepartments],
      assignedProjects: [...u.scope.assignedProjects],
      assignedRegions: [...u.scope.assignedRegions],
    });
    setEditRights(u.adminRights ? { ...u.adminRights } : { ...DEFAULT_LIMITED_ADMIN_RIGHTS });
    setEditDeptScopeSearch('');
    setActionErr(null);
  };

  const toggleScopeItem = (
    setter: React.Dispatch<React.SetStateAction<AccessScope>>,
    field: keyof AccessScope,
    val: string,
  ) => {
    setter((prev) => {
      const list = prev[field] as string[];
      const next = list.includes(val) ? list.filter((x) => x !== val) : [...list, val];
      return { ...prev, [field]: next };
    });
  };

  const handleConfirmAction = async () => {
    if (!confirmModal) return;
    setBusy(true);
    setActionErr(null);
    setStatusMsg(null);
    try {
      if (confirmModal.kind === 'deactivate') {
        await adminUpdateUser(confirmModal.user.uid, { active: confirmModal.nextActive });
        setStatusMsg(
          `${confirmModal.user.employeeCode} ${confirmModal.nextActive ? 'reactivated' : 'deactivated'}.`,
        );
      } else if (confirmModal.kind === 'reset_totp') {
        await adminResetUserTotp(confirmModal.user.uid);
        setStatusMsg(`Authenticator (TOTP) reset for ${confirmModal.user.employeeCode}.`);
      } else if (confirmModal.kind === 'force_logout') {
        await adminForceLogoutUser(confirmModal.user.uid);
        setStatusMsg(`Forced logout completed for ${confirmModal.user.employeeCode}.`);
      } else if (confirmModal.kind === 'access_change') {
        await adminUpdateUser(confirmModal.user.uid, {
          displayLabel: confirmModal.draft.displayLabel,
          department: confirmModal.draft.department,
          site: confirmModal.draft.site,
          jobRole: confirmModal.draft.jobRole,
          accessLevel: confirmModal.draft.accessLevel,
          scope: confirmModal.draft.scope,
          ...(confirmModal.draft.accessLevel === 'admin' && confirmModal.draft.adminRights
            ? { adminRights: confirmModal.draft.adminRights }
            : {}),
        });
        setStatusMsg(`Profile, access & scope updated for ${confirmModal.user.employeeCode}.`);
        setEditingUser(null);
      }
      setConfirmModal(null);
      load();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPassUser) return;
    setBusy(true);
    setActionErr(null);
    try {
      await adminResetUserPassword(resetPassUser.uid, tempResetPassword);
      setStatusMsg(
        `Temporary password issued for ${resetPassUser.employeeCode}. User must change password at next sign-in.`,
      );
      setResetPassUser(null);
      setTempResetPassword('');
      load();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDepartment.trim()) {
      setActionErr('Department is required to create a user.');
      return;
    }
    setBusy(true);
    setActionErr(null);
    setStatusMsg(null);
    try {
      await adminCreateUser({
        employeeCode: newCode,
        displayLabel: newLabel,
        department: newDepartment,
        site: newSite,
        jobRole: newRole,
        accessLevel: newLevel,
        temporaryPassword: newTempPass,
        scope: newScope,
        ...(newLevel === 'admin' ? { adminRights: newAdminRights } : {}),
      });
      setStatusMsg(
        `Created user ${newCode.toUpperCase()} (${newDepartment} · ${newSite}) with temporary password.`,
      );
      setNewCode('');
      setNewLabel('');
      setNewTempPass('');
      setNewScope(EMPTY_SCOPE);
      load();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to create user.');
    } finally {
      setBusy(false);
    }
  };

  const handleCsvUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setActionErr(null);
    setStatusMsg(null);
    try {
      const res = await adminBulkUploadUsersCsv(csvText);
      setCsvResult({ createdCount: res.createdCount, errors: res.errors });
      setStatusMsg(`CSV import processed: ${res.createdCount} user(s) created.`);
      load();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Bulk CSV upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCsvFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setCsvText(reader.result);
    };
    reader.readAsText(file);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionErr(null);
    try {
      await adminUpdateSettings({
        ...(isSuperAdmin ? { minGroupSize: minGroup } : {}),
        ...(canManageOrg || canRaiseK || isSuperAdmin
          ? { sessionTimeoutMinutes: sessionMin, sharedDeviceTimeoutSeconds: sharedSec }
          : {}),
      });
      setStatusMsg('Minimum group size & session timeout settings saved.');
      onOrgUpdated();
      load();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to save settings.');
    }
  };

  const handleSaveSurveySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reminderCfg) return;
    setBusy(true);
    setActionErr(null);
    try {
      await adminUpdateSurveySettings({
        surveyQuestions: questions,
        surveyCycles: cycles,
        enabledLanguages: enabledLangs,
        reminderConfig: reminderCfg,
      });
      setStatusMsg('Survey questions, cycles, languages & reminders updated.');
      onOrgUpdated();
      load();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to update survey settings.');
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        {error}
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Loading Admin Console...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Navigation Tabs */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Settings className="h-5 w-5 text-teal-600" />
              {isSuperAdmin ? 'Super Admin Console' : 'Limited Admin Console'}
            </h2>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
              <Lock className="h-3.5 w-3.5 text-teal-600" />
              Zero response-person linkage enforced. Minimum group size: k&ge;{overview.settings.minGroupSizeFloor} (free-text comments hidden below 5 responses).
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {[
            { id: 'users', label: `Users (${overview.users.length})`, Icon: Users },
            { id: 'create_user', label: 'Create User', Icon: UserPlus },
            { id: 'bulk_csv', label: 'Bulk CSV Users', Icon: FileSpreadsheet },
            {
              id: 'org',
              label:
                pendingDeptRequests.length > 0
                  ? `Organisation & Requests (${pendingDeptRequests.length})`
                  : 'Organisation & Thresholds',
              Icon: Building2,
            },
            { id: 'initiatives', label: `HR Initiatives (${overview.initiatives?.length ?? 0})`, Icon: Calendar },
            { id: 'survey_settings', label: 'Survey Settings', Icon: Sliders },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id as AdminTab);
                setActionErr(null);
                setStatusMsg(null);
              }}
              className={`inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                tab === id
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {statusMsg && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
            {statusMsg}
          </div>
        )}
        {actionErr && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            {actionErr}
          </div>
        )}
      </div>

      {/* TAB 1: User List with Search & Filters */}
      {tab === 'users' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 grid gap-3 sm:grid-cols-12">
            <div className="relative sm:col-span-5">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Employee Code, alias, department, site, or job role..."
                className="min-h-[42px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs text-slate-900"
              />
            </div>
            <div className="sm:col-span-4">
              <select
                value={filterAccess}
                onChange={(e) => setFilterAccess(e.target.value as AccessLevel | 'all')}
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900"
              >
                <option value="all">All Access Levels (12)</option>
                {org.accessMatrix.map((m) => (
                  <option key={m.accessLevel} value={m.accessLevel}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <select
                value={filterStatus}
                onChange={(e) =>
                  setFilterStatus(e.target.value as 'all' | 'active' | 'inactive' | 'locked')
                }
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active Only</option>
                <option value="inactive">Deactivated</option>
                <option value="locked">Locked (15m Lockout)</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-2.5 pr-3">Employee Code</th>
                  <th className="py-2.5 pr-3">Alias & Job Title</th>
                  <th className="py-2.5 pr-3">Department & Site</th>
                  <th className="py-2.5 pr-3">Access Level & Scope</th>
                  <th className="py-2.5 pr-3">Auth State</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => {
                  const isLocked = Boolean(u.lockedUntil && Date.now() < u.lockedUntil);
                  const protectedFromLimited =
                    !isSuperAdmin && (u.accessLevel === 'super_admin' || u.accessLevel === 'admin');

                  return (
                    <tr key={u.uid} className={!u.active ? 'bg-slate-50/80 opacity-75' : undefined}>
                      <td className="py-3 pr-3 font-mono font-bold text-slate-900">
                        {u.employeeCode}
                      </td>
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-slate-900">{u.displayLabel}</div>
                        <div className="text-[11px] text-slate-500">{u.jobRole}</div>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-slate-800">
                          {u.department || 'Unassigned'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {u.site || 'Mumbai Head Office'}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-slate-900">
                          {ACCESS_LEVEL_LABELS[u.accessLevel]}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {[
                            u.scope.assignedSites.length ? `Sites:${u.scope.assignedSites.join(',')}` : '',
                            u.scope.assignedRegions.length ? `Reg:${u.scope.assignedRegions.join(',')}` : '',
                            u.scope.assignedProjects.length ? `Proj:${u.scope.assignedProjects.join(',')}` : '',
                            u.scope.assignedDepartments.length ? `Depts:${u.scope.assignedDepartments.length}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Default Role Boundary'}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-[11px]">
                        <div className="font-semibold text-slate-800">
                          {!u.active
                            ? 'Deactivated'
                            : isLocked
                            ? 'Locked (15m)'
                            : !u.passwordInitialized
                            ? 'Password Not Issued'
                            : u.mustChangePassword
                            ? 'Temp Password (Must Change)'
                            : 'Active'}
                        </div>
                        <div className="text-slate-500">
                          {!requiresAuthenticatorApp(u.accessLevel, overview.mfaPolicy)
                            ? 'TOTP: Not Required'
                            : u.totpEnabled
                            ? 'TOTP: Enrolled'
                            : 'TOTP: Pending First Login'}
                        </div>
                      </td>
                      <td className="py-3 text-right">
                        {protectedFromLimited ? (
                          <span className="text-[11px] text-slate-400">Super Admin Only</span>
                        ) : (
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {canManageUsers && (
                              <button
                                type="button"
                                onClick={() => openEditUser(u)}
                                className="min-h-[34px] whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
                              >
                                Edit User
                              </button>
                            )}
                            {canResetMfa && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResetPassUser(u);
                                    setTempResetPassword('');
                                    setActionErr(null);
                                  }}
                                  className="min-h-[34px] whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
                                >
                                  Reset Password
                                </button>
                                {u.accessLevel !== 'employee_worker' && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmModal({ kind: 'reset_totp', user: u })}
                                    className="min-h-[34px] whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
                                  >
                                    Reset 2FA
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setConfirmModal({ kind: 'force_logout', user: u })}
                                  className="min-h-[34px] whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
                                >
                                  Force Logout
                                </button>
                              </>
                            )}
                            {canManageUsers && u.uid !== profile.uid && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmModal({
                                    kind: 'deactivate',
                                    user: u,
                                    nextActive: !u.active,
                                  })
                                }
                                className={`min-h-[34px] whitespace-nowrap rounded border px-2.5 text-[11px] font-semibold ${
                                  u.active
                                    ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
                                    : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                }`}
                              >
                                {u.active ? 'Deactivate' : 'Reactivate'}
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Create Single User */}
      {tab === 'create_user' && (
        <form onSubmit={handleCreateUser} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <UserPlus className="h-4 w-4 text-teal-600" />
            Create User & Issue Temporary Password
          </div>
          {!canManageUsers ? (
            <p className="text-xs text-rose-700">Your Limited Admin rights do not permit creating users.</p>
          ) : (
            <>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  1. Profile Identity, Department &amp; Home Site
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Employee Code *</label>
                    <input
                      required
                      value={newCode}
                      onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                      placeholder="e.g. EMP2045"
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Display Alias / Name *</label>
                    <input
                      required
                      value={newLabel}
                      onChange={(e) => setNewLabel(e.target.value)}
                      placeholder="e.g. Site Safety Supervisor"
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Job Role *</label>
                    <select
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                    >
                      {org.jobRoles.map((jr) => (
                        <option key={jr} value={jr}>
                          {jr}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <SearchableDepartmentSelect
                      label="Department"
                      required
                      value={newDepartment}
                      onChange={setNewDepartment}
                      departments={activeDepartmentsList}
                      departmentGroups={orderedGroups.filter((g) => g.active)}
                      allowOtherRequest
                      requestContext="user_form"
                      onRequestSubmitted={() => {
                        load();
                        onOrgUpdated();
                      }}
                      testId="create-user-department-select"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">Site *</label>
                    <select
                      value={newSite}
                      onChange={(e) => setNewSite(e.target.value)}
                      className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    >
                      {overview.sites.filter((s) => s.active).map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name} ({s.region})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  2. Access Level, Security &amp; Dashboard Scope
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Access Level</label>
                    <select
                      value={newLevel}
                      onChange={(e) => setNewLevel(e.target.value as AccessLevel)}
                      disabled={!canAssignScope}
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold disabled:bg-slate-100"
                    >
                      {org.accessMatrix
                        .filter(
                          (m) =>
                            isSuperAdmin ||
                            (m.accessLevel !== 'super_admin' && m.accessLevel !== 'admin'),
                        )
                        .map((m) => (
                          <option key={m.accessLevel} value={m.accessLevel}>
                            {m.label}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Temporary Password (min {minPasswordLengthForRole(newLevel)} chars)
                    </label>
                    <input
                      required
                      type="password"
                      minLength={minPasswordLengthForRole(newLevel)}
                      value={newTempPass}
                      onChange={(e) => setNewTempPass(e.target.value)}
                      placeholder={`At least ${minPasswordLengthForRole(newLevel)} characters`}
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                    />
                  </div>
                </div>
              </div>

              {canAssignScope && newLevel === 'admin' && isSuperAdmin && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                  <div className="mb-2 text-xs font-bold text-slate-900">
                    Limited Admin Rights (Granular Delegation)
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {ADMIN_RIGHT_LABELS.map(({ key, label }) => (
                      <label key={key} className="flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={newAdminRights[key]}
                          onChange={(e) =>
                            setNewAdminRights((prev) => ({ ...prev, [key]: e.target.checked }))
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {canAssignScope &&
                ['site_manager', 'dept_manager', 'project_manager', 'regional_manager', 'hr_site_partner'].includes(
                  newLevel,
                ) && (
                  <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2">
                    <div>
                      <div className="mb-1.5 text-xs font-semibold text-slate-800">
                        Assigned Sites, Regions &amp; Projects (Scope)
                      </div>
                      <div className="max-h-48 space-y-1 overflow-y-auto rounded border border-slate-200 bg-white p-2 text-xs">
                        {overview.sites.map((s) => (
                          <label key={s.id} className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={newScope.assignedSites.includes(s.name)}
                              onChange={() => toggleScopeItem(setNewScope, 'assignedSites', s.name)}
                            />
                            Site: {s.name}
                          </label>
                        ))}
                        {org.regions.map((r) => (
                          <label key={r} className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={newScope.assignedRegions.includes(r)}
                              onChange={() => toggleScopeItem(setNewScope, 'assignedRegions', r)}
                            />
                            Region: {r}
                          </label>
                        ))}
                        {overview.projects.map((p) => (
                          <label key={p.id} className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={newScope.assignedProjects.includes(p.id)}
                              onChange={() => toggleScopeItem(setNewScope, 'assignedProjects', p.id)}
                            />
                            Project: {p.code} ({p.site})
                          </label>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800">
                          Assigned Departments Scope (Grouped)
                        </span>
                        <input
                          type="search"
                          value={newDeptScopeSearch}
                          onChange={(e) => setNewDeptScopeSearch(e.target.value)}
                          placeholder="Filter depts..."
                          className="w-36 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px]"
                        />
                      </div>
                      <div className="max-h-48 space-y-2 overflow-y-auto rounded border border-slate-200 bg-white p-2 text-xs">
                        {orderedGroups.map((grp) => {
                          const q = newDeptScopeSearch.trim().toLowerCase();
                          const groupDepts = activeDepartmentsList.filter(
                            (d) =>
                              (d.groupId || 'grp-general') === grp.id &&
                              (!q ||
                                d.name.toLowerCase().includes(q) ||
                                grp.name.toLowerCase().includes(q)),
                          );
                          if (groupDepts.length === 0) return null;
                          return (
                            <div key={grp.id}>
                              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                                {grp.name}
                              </div>
                              <div className="space-y-1 pl-1">
                                {groupDepts.map((d) => (
                                  <label key={d.id} className="flex items-center gap-2">
                                    <input
                                      type="checkbox"
                                      checked={newScope.assignedDepartments.includes(d.name)}
                                      onChange={() =>
                                        toggleScopeItem(setNewScope, 'assignedDepartments', d.name)
                                      }
                                    />
                                    <span>{d.name}</span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                <UserPlus className="h-4 w-4" />
                {busy ? 'Creating...' : 'Create User Account'}
              </button>
            </>
          )}
        </form>
      )}

      {/* TAB 3: Bulk CSV Upload */}
      {tab === 'bulk_csv' && (
        <form onSubmit={handleCsvUpload} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Upload className="h-4 w-4 text-teal-600" />
                Bulk CSV User Upload
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                Required columns: <code className="font-mono">employeeCode,displayLabel,department,site,jobRole,accessLevel,temporaryPassword,sites,departments,projects,regions</code> (separate multiple scope items with <code className="font-mono">|</code>; e.g. department <code className="font-mono">Civil</code> or <code className="font-mono">Procurement</code>).
              </p>
            </div>
            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50">
              <Upload className="h-3.5 w-3.5" />
              Choose .CSV File
              <input type="file" accept=".csv,text/csv" onChange={handleCsvFileSelect} className="hidden" />
            </label>
          </div>

          <textarea
            rows={7}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="Paste CSV rows matching the columns above..."
            className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs text-slate-900"
          />

          <button
            type="submit"
            disabled={busy || !canManageUsers}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            <FileSpreadsheet className="h-4 w-4" />
            {busy ? 'Importing CSV...' : 'Import Users from CSV'}
          </button>

          {csvResult && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="font-bold text-slate-900">
                Created: {csvResult.createdCount} · Skipped: {csvResult.errors.length}
              </div>
              {csvResult.errors.length > 0 && (
                <ul className="mt-2 space-y-1 text-rose-700">
                  {csvResult.errors.map((er, idx) => (
                    <li key={idx}>
                      Row {er.row} ({er.employeeCode}): {er.error}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </form>
      )}

      {/* TAB 4: Organisation & Privacy Thresholds */}
      {tab === 'org' && (
        <div className="space-y-5">
          <form
            onSubmit={handleSaveSettings}
            className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-4"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Min Group Size (k &ge; 1, Super Admin only)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                disabled={!isSuperAdmin}
                value={minGroup}
                onChange={(e) => {
                  const val = Math.floor(Number(e.target.value));
                  setMinGroup(Number.isFinite(val) ? Math.max(1, Math.min(100, val)) : 1);
                }}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm disabled:bg-slate-100"
              />
              <p className="mt-1 text-[10px] text-slate-500">
                Free-text comments stay hidden below 5 responses. Changes are logged in the audit trail.
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Session Idle Timeout (min)
              </label>
              <input
                type="number"
                min={5}
                max={120}
                disabled={!canManageOrg && !canRaiseK}
                value={sessionMin}
                onChange={(e) => setSessionMin(Number(e.target.value))}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Shared Site Device Logout (sec)
              </label>
              <input
                type="number"
                min={30}
                max={600}
                disabled={!canManageOrg && !canRaiseK}
                value={sharedSec}
                onChange={(e) => setSharedSec(Number(e.target.value))}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm disabled:bg-slate-100"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={!isSuperAdmin && !canRaiseK && !canManageOrg}
                className="min-h-[42px] w-full rounded-lg bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Save Thresholds
              </button>
            </div>
          </form>

          {canManageOrg && (
            <div className="grid gap-4 lg:grid-cols-2">
              {/* Sites */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-xs font-bold text-slate-900">
                  Sites ({overview.sites.length})
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await adminCreateSite({
                      name: newSiteName,
                      region: newSiteReg,
                      headcount: newSiteHc,
                      isPilot: false,
                    });
                    setNewSiteName('');
                    setStatusMsg('Site added.');
                    load();
                    onOrgUpdated();
                  }}
                  className="flex flex-wrap gap-2"
                >
                  <input
                    required
                    value={newSiteName}
                    onChange={(e) => setNewSiteName(e.target.value)}
                    placeholder="New site name"
                    className="min-h-[40px] flex-1 rounded-lg border border-slate-300 px-2.5 text-xs"
                  />
                  <select
                    value={newSiteReg}
                    onChange={(e) => setNewSiteReg(e.target.value as Region)}
                    className="min-h-[40px] rounded-lg border border-slate-300 px-2 text-xs"
                  >
                    {org.regions.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={5}
                    value={newSiteHc}
                    onChange={(e) => setNewSiteHc(Number(e.target.value))}
                    className="min-h-[40px] w-16 rounded-lg border border-slate-300 px-2 text-xs"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </form>
                <div className="max-h-52 divide-y divide-slate-100 overflow-y-auto text-xs">
                  {overview.sites.map((s) => (
                    <div key={s.id} className="flex items-center justify-between py-2">
                      <div>
                        <span className="font-semibold text-slate-900">{s.name}</span>
                        <span className="ml-2 text-slate-500">({s.region})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          adminUpdateSite(s.id, { active: !s.active }).then(() => {
                            load();
                            onOrgUpdated();
                          })
                        }
                        className={`rounded border px-2 py-1 text-[11px] font-semibold ${
                          s.active
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-slate-300 bg-slate-100 text-slate-600'
                        }`}
                      >
                        {s.active ? 'Active' : 'Inactive'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Pending & Recent "Other / Request new department" Approval Queue */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <Inbox className="h-4 w-4 text-indigo-600" />
                    Pending "Other / Request new department" Approval Queue ({pendingDeptRequests.length})
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Requests are unlinked from any survey responses. Approving immediately adds the department to all dropdowns.
                  </span>
                </div>

                {pendingDeptRequests.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                    No pending department requests. Employees or managers can submit requests via "Other / Request new department" in the dropdown.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pendingDeptRequests.map((req: DepartmentChangeRequest) => {
                      const draft = reqReviewDrafts[req.id] ?? {
                        name: req.requestedName,
                        shortName: req.requestedName.slice(0, 22),
                        groupId: req.groupId,
                        headcount: 25,
                        note: '',
                      };
                      const updateDraft = (patch: Partial<typeof draft>) =>
                        setReqReviewDrafts((prev) => ({
                          ...prev,
                          [req.id]: { ...draft, ...patch },
                        }));

                      return (
                        <div
                          key={req.id}
                          className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 text-xs space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-bold text-slate-900">{req.requestedName}</span>
                              <span className="ml-2 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                                {req.groupName}
                              </span>
                              <span className="ml-2 text-[11px] text-slate-500">
                                Source: {req.sourceContext} · {req.createdAt.slice(0, 10)}
                              </span>
                            </div>
                            {req.notes && (
                              <span className="text-[11px] italic text-slate-600">
                                Note: "{req.notes}"
                              </span>
                            )}
                          </div>

                          <div className="grid gap-2 sm:grid-cols-5">
                            <input
                              value={draft.name}
                              onChange={(e) => updateDraft({ name: e.target.value })}
                              placeholder="Final Department Name"
                              className="min-h-[36px] rounded border border-slate-300 bg-white px-2 text-xs sm:col-span-2"
                            />
                            <select
                              value={draft.groupId}
                              onChange={(e) => updateDraft({ groupId: e.target.value })}
                              className="min-h-[36px] rounded border border-slate-300 bg-white px-2 text-xs"
                            >
                              {orderedGroups.filter((g) => g.active).map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name}
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min={1}
                              value={draft.headcount}
                              onChange={(e) => updateDraft({ headcount: Math.max(1, Number(e.target.value) || 25) })}
                              title="Department Headcount"
                              className="min-h-[36px] rounded border border-slate-300 bg-white px-2 text-xs"
                            />
                            <input
                              value={draft.note}
                              onChange={(e) => updateDraft({ note: e.target.value })}
                              placeholder="Reviewer note"
                              className="min-h-[36px] rounded border border-slate-300 bg-white px-2 text-xs"
                            />
                          </div>

                          <div className="flex flex-wrap justify-end gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                setActionErr(null);
                                try {
                                  await adminReviewDepartmentRequest(req.id, {
                                    decision: 'reject',
                                    reviewerNote: draft.note || 'Rejected by Admin',
                                  });
                                  setStatusMsg(`Rejected request "${req.requestedName}".`);
                                  load();
                                } catch (err) {
                                  setActionErr(err instanceof Error ? err.message : 'Unable to reject request.');
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded border border-rose-300 bg-white px-3 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                setActionErr(null);
                                try {
                                  await adminReviewDepartmentRequest(req.id, {
                                    decision: 'approve',
                                    finalName: draft.name,
                                    shortName: draft.shortName,
                                    groupId: draft.groupId,
                                    headcount: draft.headcount,
                                    reviewerNote: draft.note || 'Approved by Admin',
                                  });
                                  setStatusMsg(`Approved & added department "${draft.name}".`);
                                  load();
                                  onOrgUpdated();
                                } catch (err) {
                                  setActionErr(err instanceof Error ? err.message : 'Unable to approve request.');
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded bg-emerald-700 px-3 text-[11px] font-semibold text-white hover:bg-emerald-800"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve &amp; Add Department
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Department Groups Management (Add, Rename, Merge, Activate/Deactivate) */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <Layers className="h-4 w-4 text-teal-600" />
                    Department Groups ({overview.departmentGroups?.length ?? orderedGroups.length}) — Zero-Loss Rename &amp; Merge
                  </div>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setActionErr(null);
                    try {
                      await adminCreateDepartmentGroup(newGroupName);
                      setNewGroupName('');
                      setStatusMsg('Department group added.');
                      load();
                      onOrgUpdated();
                    } catch (err) {
                      setActionErr(err instanceof Error ? err.message : 'Unable to add group.');
                    }
                  }}
                  className="flex flex-wrap gap-2"
                >
                  <input
                    required
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    placeholder="New group heading (e.g. DIGITAL & AUTOMATION)"
                    className="min-h-[40px] flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 text-xs uppercase"
                  />
                  <button
                    type="submit"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <FolderPlus className="h-4 w-4" />
                    Add Group
                  </button>
                </form>

                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                  {orderedGroups.map((g) => {
                    const deptCount = overview.departments.filter(
                      (d) => d.groupId === g.id && d.active,
                    ).length;
                    return (
                      <div
                        key={g.id}
                        className={`flex flex-col justify-between gap-2 rounded-lg border p-2.5 ${
                          g.active ? 'border-slate-200 bg-slate-50/70' : 'border-slate-200 bg-slate-100/70 opacity-70'
                        }`}
                      >
                        <div>
                          <div className="font-bold text-slate-900">{g.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {deptCount} active dept(s) · {g.active ? 'Active' : 'Inactive'}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGroup(g);
                              setEditGroupName(g.name);
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Edit3 className="h-3 w-3" />
                            Rename
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMergingGroup(g);
                              const firstOther = orderedGroups.find((x) => x.id !== g.id && x.active);
                              setMergeGroupTargetId(firstOther?.id ?? '');
                            }}
                            className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                          >
                            <GitMerge className="h-3 w-3" />
                            Merge
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              adminUpdateDepartmentGroup(g.id, { active: !g.active })
                                .then(() => {
                                  load();
                                  onOrgUpdated();
                                })
                                .catch((err) =>
                                  setActionErr(err instanceof Error ? err.message : 'Unable to update group.'),
                                )
                            }
                            className={`rounded border px-2 py-1 text-[11px] font-semibold ${
                              g.active
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : 'border-slate-300 bg-white text-slate-600'
                            }`}
                          >
                            {g.active ? 'Active' : 'Inactive'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Grouped Departments (Add, Rename, Move Group, Merge, Activate/Deactivate) */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-900">
                    Grouped Departments ({overview.departments.filter((d) => d.active).length} active /{' '}
                    {overview.departments.length} total)
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <input
                      type="search"
                      value={deptFilterText}
                      onChange={(e) => setDeptFilterText(e.target.value)}
                      placeholder="Filter departments..."
                      className="min-h-[34px] rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                    <select
                      value={deptGroupFilter}
                      onChange={(e) => setDeptGroupFilter(e.target.value)}
                      className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-xs"
                    >
                      <option value="all">All Groups</option>
                      {orderedGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
                      <input
                        type="checkbox"
                        checked={showInactiveDepts}
                        onChange={(e) => setShowInactiveDepts(e.target.checked)}
                      />
                      Show merged / inactive
                    </label>
                  </div>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setActionErr(null);
                    try {
                      await adminCreateDepartment({
                        name: newDeptName,
                        shortName: (newDeptShortName || newDeptName).slice(0, 22),
                        groupId: newDeptGroupId,
                        headcount: newDeptHc,
                      });
                      setNewDeptName('');
                      setNewDeptShortName('');
                      setStatusMsg('Department added under group.');
                      load();
                      onOrgUpdated();
                    } catch (err) {
                      setActionErr(err instanceof Error ? err.message : 'Unable to add department.');
                    }
                  }}
                  className="grid gap-2 sm:grid-cols-12"
                >
                  <input
                    required
                    value={newDeptName}
                    onChange={(e) => setNewDeptName(e.target.value)}
                    placeholder="New department name *"
                    className="min-h-[40px] rounded-lg border border-slate-300 px-2.5 text-xs sm:col-span-4"
                  />
                  <input
                    value={newDeptShortName}
                    onChange={(e) => setNewDeptShortName(e.target.value)}
                    placeholder="Short label (optional)"
                    className="min-h-[40px] rounded-lg border border-slate-300 px-2.5 text-xs sm:col-span-3"
                  />
                  <select
                    value={newDeptGroupId}
                    onChange={(e) => setNewDeptGroupId(e.target.value)}
                    className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2 text-xs sm:col-span-3"
                  >
                    {orderedGroups.filter((g) => g.active).map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={newDeptHc}
                    onChange={(e) => setNewDeptHc(Math.max(1, Number(e.target.value) || 25))}
                    title="Headcount"
                    className="min-h-[40px] rounded-lg border border-slate-300 px-2 text-xs sm:col-span-1"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 sm:col-span-1"
                    aria-label="Add Department"
                  >
                    <Plus className="mx-auto h-4 w-4" />
                  </button>
                </form>

                <div className="max-h-96 space-y-3 overflow-y-auto rounded-lg border border-slate-200 p-3 text-xs">
                  {orderedGroups
                    .filter((g) => deptGroupFilter === 'all' || g.id === deptGroupFilter)
                    .map((grp) => {
                      const q = deptFilterText.trim().toLowerCase();
                      const rows = overview.departments.filter((d) => {
                        if ((d.groupId || 'grp-support') !== grp.id) return false;
                        if (!showInactiveDepts && !d.active) return false;
                        if (!q) return true;
                        return (
                          d.name.toLowerCase().includes(q) ||
                          d.shortName.toLowerCase().includes(q) ||
                          grp.name.toLowerCase().includes(q)
                        );
                      });
                      if (rows.length === 0) return null;
                      return (
                        <div key={grp.id} className="space-y-1">
                          <div className="sticky top-0 z-10 rounded bg-slate-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-indigo-800">
                            {grp.name} ({rows.length})
                          </div>
                          <div className="divide-y divide-slate-100">
                            {rows.map((d) => (
                              <div
                                key={d.id}
                                className={`flex flex-wrap items-center justify-between gap-2 py-2 pl-2 ${
                                  !d.active ? 'opacity-65' : ''
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <span className="font-semibold text-slate-900">{d.name}</span>
                                  <span className="ml-2 font-mono text-[10px] text-slate-500">
                                    [{d.shortName}] · HC {d.headcount}
                                  </span>
                                  {d.mergedIntoName && (
                                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                      Merged into {d.mergedIntoName}
                                    </span>
                                  )}
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingDept(d);
                                      setEditDeptNameVal(d.name);
                                      setEditDeptShortVal(d.shortName);
                                      setEditDeptGroupVal(d.groupId || orderedGroups[0]?.id || 'grp-support');
                                      setEditDeptHcVal(d.headcount);
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    <Edit3 className="h-3 w-3" />
                                    Edit
                                  </button>
                                  {d.active && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setMergingDept(d);
                                        const firstTarget = overview.departments.find(
                                          (x) => x.id !== d.id && x.active,
                                        );
                                        setMergeDeptTargetId(firstTarget?.id ?? '');
                                      }}
                                      className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                                    >
                                      <GitMerge className="h-3 w-3" />
                                      Merge
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      adminUpdateDepartment(d.id, { active: !d.active }).then(() => {
                                        load();
                                        onOrgUpdated();
                                      })
                                    }
                                    className={`rounded border px-2 py-1 text-[11px] font-semibold ${
                                      d.active
                                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                        : 'border-slate-300 bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    {d.active ? 'Active' : 'Inactive'}
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* Projects */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-xs font-bold text-slate-900">
                  Projects ({overview.projects.length})
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await adminCreateProject({
                      code: newProjCode,
                      name: newProjName,
                      site: newProjSite,
                      headcount: newProjHc,
                      isPilot: false,
                    });
                    setNewProjCode('');
                    setNewProjName('');
                    setStatusMsg('Project added.');
                    load();
                    onOrgUpdated();
                  }}
                  className="space-y-2"
                >
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input
                      required
                      value={newProjCode}
                      onChange={(e) => setNewProjCode(e.target.value)}
                      placeholder="Code (e.g. EPC-SUR-01)"
                      className="min-h-[40px] rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                    <select
                      value={newProjSite}
                      onChange={(e) => setNewProjSite(e.target.value)}
                      className="min-h-[40px] rounded-lg border border-slate-300 px-2 text-xs"
                    >
                      {overview.sites.map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={5}
                      value={newProjHc}
                      onChange={(e) => setNewProjHc(Number(e.target.value))}
                      placeholder="Headcount"
                      className="min-h-[40px] rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      required
                      value={newProjName}
                      onChange={(e) => setNewProjName(e.target.value)}
                      placeholder="Project title"
                      className="min-h-[40px] flex-1 rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                    <button
                      type="submit"
                      className="min-h-[40px] rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white"
                    >
                      Add
                    </button>
                  </div>
                </form>
                <div className="max-h-44 divide-y divide-slate-100 overflow-y-auto text-xs">
                  {overview.projects.map((p) => (
                    <div key={p.id} className="flex items-center justify-between py-2">
                      <div className="min-w-0 pr-2">
                        <span className="font-mono font-semibold text-slate-900">{p.code}</span>{' '}
                        <span className="truncate text-slate-700">{p.name}</span>
                        <span className="ml-1.5 text-[11px] text-slate-500">({p.site})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          adminUpdateProject(p.id, { active: !p.active }).then(() => {
                            load();
                            onOrgUpdated();
                          })
                        }
                        className={`shrink-0 rounded border px-2 py-1 text-[11px] font-semibold ${
                          p.active
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-slate-300 bg-slate-100 text-slate-600'
                        }`}
                      >
                        {p.active ? 'Active' : 'Inactive'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Job Roles */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-xs font-bold text-slate-900">
                  Job Roles ({overview.jobRoles.length})
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await adminCreateJobRole(newJobRoleName);
                    setNewJobRoleName('');
                    setStatusMsg('Job role added.');
                    load();
                    onOrgUpdated();
                  }}
                  className="flex gap-2"
                >
                  <input
                    required
                    value={newJobRoleName}
                    onChange={(e) => setNewJobRoleName(e.target.value)}
                    placeholder="Add job role (e.g. Rigging Foreman)"
                    className="min-h-[40px] flex-1 rounded-lg border border-slate-300 px-2.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white"
                  >
                    Add
                  </button>
                </form>
                <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
                  {overview.jobRoles.map((jr) => (
                    <button
                      key={jr.id}
                      type="button"
                      onClick={() =>
                        adminUpdateJobRole(jr.id, !jr.active).then(() => {
                          load();
                          onOrgUpdated();
                        })
                      }
                      className={`rounded border px-2 py-1 text-[11px] font-medium ${
                        jr.active
                          ? 'border-slate-300 bg-slate-50 text-slate-800'
                          : 'border-slate-200 bg-white text-slate-400 line-through'
                      }`}
                    >
                      {jr.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Bulk CSV Import for Sites, Departments & Projects */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <FileSpreadsheet className="h-4 w-4 text-teal-600" />
                      Bulk CSV Import — Sites, Departments &amp; Projects
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      Replace editable default lists or append your real organisation structure via CSV.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(['sites', 'departments', 'projects'] as const).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => {
                          setOrgCsvKind(kind);
                          setOrgCsvText(
                            kind === 'sites'
                              ? 'name,region,headcount,isPilot\n'
                              : kind === 'departments'
                              ? 'name,shortName,group,headcount\n'
                              : 'code,name,site,region,headcount,isPilot\n',
                          );
                        }}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold capitalize ${
                          orgCsvKind === kind
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        {kind}
                      </button>
                    ))}
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100">
                      <Upload className="h-3 w-3" />
                      Load .CSV
                      <input
                        type="file"
                        accept=".csv,text/csv"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const reader = new FileReader();
                          reader.onload = () => {
                            if (typeof reader.result === 'string') setOrgCsvText(reader.result);
                          };
                          reader.readAsText(f);
                        }}
                      />
                    </label>
                  </div>
                </div>

                <textarea
                  rows={4}
                  value={orgCsvText}
                  onChange={(e) => setOrgCsvText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs text-slate-900"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={orgCsvReplace}
                      onChange={(e) => setOrgCsvReplace(e.target.checked)}
                    />
                    Replace existing {orgCsvKind} defaults with this CSV list
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setActionErr(null);
                      setStatusMsg(null);
                      try {
                        if (orgCsvKind === 'sites') {
                          const r = await adminBulkUploadSitesCsv(orgCsvText, orgCsvReplace);
                          setStatusMsg(
                            `Imported ${r.upsertedCount} site(s).${r.errors.length ? ` ${r.errors.length} row(s) skipped.` : ''}`,
                          );
                        } else if (orgCsvKind === 'departments') {
                          const r = await adminBulkUploadDepartmentsCsv(orgCsvText, orgCsvReplace);
                          setStatusMsg(
                            `Imported ${r.upsertedCount} department(s).${r.errors.length ? ` ${r.errors.length} row(s) skipped.` : ''}`,
                          );
                        } else {
                          const r = await adminBulkUploadProjectsCsv(orgCsvText, orgCsvReplace);
                          setStatusMsg(
                            `Imported ${r.upsertedCount} project(s).${r.errors.length ? ` ${r.errors.length} row(s) skipped.` : ''}`,
                          );
                        }
                        load();
                        onOrgUpdated();
                      } catch (err) {
                        setActionErr(err instanceof Error ? err.message : 'Org CSV import failed.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="min-h-[40px] rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    Import {orgCsvKind} CSV
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: HR Initiatives & Org Events (Manual + Bulk CSV) */}
      {tab === 'initiatives' && (
        <div className="space-y-5">
          {!canManageOrg && !canManageSurvey ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-600">
              Admin organisation management permission required to add or upload HR initiatives.
            </div>
          ) : (
            <>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  setActionErr(null);
                  setStatusMsg(null);
                  try {
                    await adminCreateInitiative({
                      title: initTitle,
                      category: initCategory,
                      launchDate: initLaunchDate,
                      site: initSite,
                      region: initRegion,
                      department: initDept,
                      targetDimension: initDim,
                      description: initDesc,
                    });
                    setInitTitle('');
                    setInitDesc('');
                    setStatusMsg('HR initiative date recorded for before/after analytics.');
                    load();
                  } catch (err) {
                    setActionErr(err instanceof Error ? err.message : 'Unable to save initiative.');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-5"
              >
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Calendar className="h-4 w-4 text-teal-600" />
                  Add HR Initiative / Event Launch Date
                </div>
                <p className="text-xs text-slate-600">
                  Before/after impact charts and trend markers appear once real responses span at least two eligible periods.
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700">Title</label>
                    <input
                      required
                      value={initTitle}
                      onChange={(e) => setInitTitle(e.target.value)}
                      placeholder="e.g. Site Cooling & Hydration Stations"
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Launch Date</label>
                    <input
                      type="date"
                      required
                      value={initLaunchDate}
                      onChange={(e) => setInitLaunchDate(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Category</label>
                    <select
                      value={initCategory}
                      onChange={(e) => setInitCategory(e.target.value as 'HR Initiative' | 'Org Event')}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                    >
                      <option value="HR Initiative">HR Initiative</option>
                      <option value="Org Event">Org Event</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Target Dimension</label>
                    <select
                      value={initDim}
                      onChange={(e) => setInitDim(e.target.value as DimensionKey)}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                    >
                      {(Object.keys(SHORT_DIMENSION_LABELS) as DimensionKey[]).map((dk) => (
                        <option key={dk} value={dk}>
                          {SHORT_DIMENSION_LABELS[dk]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Site</label>
                    <select
                      value={initSite}
                      onChange={(e) => setInitSite(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                    >
                      <option value="All Sites">All Sites</option>
                      {overview.sites.map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Region</label>
                    <select
                      value={initRegion}
                      onChange={(e) => setInitRegion(e.target.value as Region | 'All Regions')}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                    >
                      <option value="All Regions">All Regions</option>
                      {org.regions.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <SearchableDepartmentSelect
                      label="Department"
                      value={initDept}
                      onChange={setInitDept}
                      departments={activeDepartmentsList}
                      departmentGroups={orderedGroups.filter((g) => g.active)}
                      extraOptions={[
                        { value: 'All Departments', label: 'All Departments', sublabel: 'ALL GROUPS' },
                      ]}
                      testId="initiative-department-select"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Description</label>
                    <input
                      value={initDesc}
                      onChange={(e) => setInitDesc(e.target.value)}
                      placeholder="Optional note on policy or site roll-out..."
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-xs"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-4 w-4" />
                  Save HR Initiative
                </button>
              </form>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Bulk CSV Upload — HR Initiative Dates
                    </div>
                    <p className="text-[11px] text-slate-600">
                      Columns: <code className="font-mono">title,category,launchDate,site,region,department,targetDimension,description</code> (launchDate in YYYY-MM-DD)
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                    <Upload className="h-3 w-3" />
                    Load .CSV
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === 'string') setInitCsvText(reader.result);
                        };
                        reader.readAsText(f);
                      }}
                    />
                  </label>
                </div>
                <textarea
                  rows={4}
                  value={initCsvText}
                  onChange={(e) => setInitCsvText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={initCsvReplace}
                      onChange={(e) => setInitCsvReplace(e.target.checked)}
                    />
                    Replace existing initiatives
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setActionErr(null);
                      setStatusMsg(null);
                      try {
                        const r = await adminBulkUploadInitiativesCsv(initCsvText, initCsvReplace);
                        setStatusMsg(
                          `Imported ${r.createdCount} initiative(s).${r.errors.length ? ` ${r.errors.length} row(s) skipped.` : ''}`,
                        );
                        load();
                      } catch (err) {
                        setActionErr(err instanceof Error ? err.message : 'Initiative CSV failed.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="min-h-[40px] rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white"
                  >
                    Import Initiatives CSV
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="mb-3 text-xs font-bold text-slate-900">
                  Recorded HR Initiatives ({overview.initiatives?.length ?? 0})
                </div>
                {(overview.initiatives ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No HR initiatives logged yet. Add one manually or via CSV above.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {(overview.initiatives ?? []).map((ini) => (
                      <div key={ini.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div>
                          <div className="font-semibold text-slate-900">{ini.title}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {ini.launchDate} · {ini.category} · {SHORT_DIMENSION_LABELS[ini.targetDimension]} ·{' '}
                            {ini.site} · {ini.region}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await adminDeleteInitiative(ini.id);
                            setStatusMsg(`Removed "${ini.title}".`);
                            load();
                          }}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 5: Survey Settings (Questions, Cycles, Languages, Reminders) */}
      {tab === 'survey_settings' && reminderCfg && (
        <form onSubmit={handleSaveSurveySettings} className="space-y-5">
          {/* Languages */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-3 text-sm font-bold text-slate-900">
              Enabled Survey Languages ({enabledLangs.length})
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {overview.allLanguages.map((lang) => {
                const checked = enabledLangs.includes(lang.code);
                return (
                  <label
                    key={lang.code}
                    className={`flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                      checked ? 'border-slate-900 bg-slate-50 font-semibold' : 'border-slate-200'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!canManageSurvey}
                      checked={checked}
                      onChange={() => {
                        setEnabledLangs((prev) =>
                          prev.includes(lang.code)
                            ? prev.length > 1
                              ? prev.filter((c) => c !== lang.code)
                              : prev
                            : [...prev, lang.code],
                        );
                      }}
                    />
                    <span className="truncate">
                      {lang.nativeName} ({lang.name})
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Survey Questions */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-3 text-sm font-bold text-slate-900">
              Survey Questions ({questions.filter((q) => q.active).length} active)
            </div>
            <div className="space-y-2.5">
              {questions.map((q, idx) => (
                <div
                  key={q.id}
                  className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-12 sm:items-center"
                >
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 sm:col-span-4">
                    <input
                      type="checkbox"
                      disabled={!canManageSurvey}
                      checked={q.active}
                      onChange={(e) =>
                        setQuestions((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, active: e.target.checked } : item,
                          ),
                        )
                      }
                    />
                    <input
                      type="text"
                      disabled={!canManageSurvey}
                      value={q.label}
                      onChange={(e) =>
                        setQuestions((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, label: e.target.value } : item,
                          ),
                        )
                      }
                      className="min-h-[36px] w-full rounded border border-slate-300 bg-white px-2 text-xs"
                    />
                  </label>
                  <input
                    type="text"
                    disabled={!canManageSurvey}
                    value={q.prompt}
                    onChange={(e) =>
                      setQuestions((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, prompt: e.target.value } : item,
                        ),
                      )
                    }
                    className="min-h-[36px] rounded border border-slate-300 bg-white px-2.5 text-xs text-slate-700 sm:col-span-8"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Cycles & Reminders */}
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-sm font-bold text-slate-900">Survey Cycles</div>
              {canManageSurvey && (
                <div className="flex gap-2">
                  <input
                    value={newCycleName}
                    onChange={(e) => setNewCycleName(e.target.value)}
                    placeholder="Cycle name (e.g. Monthly Pulse)"
                    className="min-h-[40px] flex-1 rounded-lg border border-slate-300 px-2.5 text-xs"
                  />
                  <select
                    value={newCycleCadence}
                    onChange={(e) => setNewCycleCadence(e.target.value as 'weekly' | 'monthly')}
                    className="min-h-[40px] rounded-lg border border-slate-300 px-2 text-xs"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="weekly">Weekly</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      if (!newCycleName.trim()) return;
                      const now = new Date();
                      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
                        .toISOString()
                        .slice(0, 10);
                      const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0))
                        .toISOString()
                        .slice(0, 10);
                      setCycles((prev) => [
                        ...prev,
                        {
                          id: `cycle-${Date.now()}`,
                          name: newCycleName.trim(),
                          cadence: newCycleCadence,
                          startDate: start,
                          endDate: end,
                          active: true,
                        },
                      ]);
                      setNewCycleName('');
                    }}
                    className="min-h-[40px] rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white"
                  >
                    Add
                  </button>
                </div>
              )}
              <div className="space-y-2 text-xs">
                {cycles.map((c, idx) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">{c.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.cadence} · {c.startDate} to {c.endDate}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!canManageSurvey}
                      onClick={() =>
                        setCycles((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, active: !item.active } : item,
                          ),
                        )
                      }
                      className={`rounded border px-2 py-1 text-[11px] font-semibold ${
                        c.active
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : 'border-slate-300 bg-white text-slate-500'
                      }`}
                    >
                      {c.active ? 'Open' : 'Closed'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-sm font-bold text-slate-900">Participation Reminders</div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  disabled={!canManageSurvey}
                  checked={reminderCfg.enabled}
                  onChange={(e) =>
                    setReminderCfg({ ...reminderCfg, enabled: e.target.checked })
                  }
                />
                Enable non-targeted site & muster-board reminders
              </label>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Schedule</label>
                <input
                  disabled={!canManageSurvey}
                  value={reminderCfg.scheduleLabel}
                  onChange={(e) =>
                    setReminderCfg({ ...reminderCfg, scheduleLabel: e.target.value })
                  }
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Message Notice</label>
                <textarea
                  rows={2}
                  disabled={!canManageSurvey}
                  value={reminderCfg.messageTemplate}
                  onChange={(e) =>
                    setReminderCfg({ ...reminderCfg, messageTemplate: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs"
                />
              </div>
            </div>
          </div>

          {canManageSurvey && (
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Check className="h-4 w-4" />
              Save All Survey Settings
            </button>
          )}
        </form>
      )}

      {/* Edit User Profile, Access & Scope Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Edit User Profile, Access &amp; Scope — {editingUser.employeeCode}
            </h3>
            <div className="mt-4 space-y-3 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                  1. Profile Identity, Department &amp; Site
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-semibold text-slate-700">Display Alias</label>
                    <input
                      value={editLabel}
                      onChange={(e) => setEditLabel(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700">Job Role</label>
                    <select
                      value={editJobRole}
                      onChange={(e) => setEditJobRole(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2"
                    >
                      {org.jobRoles.map((jr) => (
                        <option key={jr} value={jr}>
                          {jr}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <SearchableDepartmentSelect
                      label="Department"
                      required
                      value={editDepartment}
                      onChange={setEditDepartment}
                      departments={activeDepartmentsList}
                      departmentGroups={orderedGroups.filter((g) => g.active)}
                      allowOtherRequest
                      requestContext="user_form"
                      onRequestSubmitted={() => {
                        load();
                        onOrgUpdated();
                      }}
                      testId="edit-user-department-select"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">Site</label>
                    <select
                      value={editSite}
                      onChange={(e) => setEditSite(e.target.value)}
                      className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2.5"
                    >
                      {overview.sites.filter((s) => s.active).map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name} ({s.region})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700">2. Access Level</label>
                <select
                  value={editAccess}
                  disabled={!canAssignScope}
                  onChange={(e) => setEditAccess(e.target.value as AccessLevel)}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2 font-semibold disabled:bg-slate-100"
                >
                  {org.accessMatrix
                    .filter(
                      (m) =>
                        isSuperAdmin ||
                        (m.accessLevel !== 'super_admin' && m.accessLevel !== 'admin'),
                    )
                    .map((m) => (
                      <option key={m.accessLevel} value={m.accessLevel}>
                        {m.label}
                      </option>
                    ))}
                </select>
              </div>

              {canAssignScope && editAccess === 'admin' && isSuperAdmin && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="mb-1.5 font-bold text-slate-900">Limited Admin Rights</div>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {ADMIN_RIGHT_LABELS.map(({ key, label }) => (
                      <label key={key} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={editRights[key]}
                          onChange={(e) =>
                            setEditRights((prev) => ({ ...prev, [key]: e.target.checked }))
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {canAssignScope && (
                <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 font-semibold text-slate-800">
                      Assigned Sites, Regions &amp; Projects (Scope)
                    </div>
                    <div className="max-h-44 space-y-1 overflow-y-auto rounded border border-slate-200 bg-white p-2">
                      {overview.sites.map((s) => (
                        <label key={s.id} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={editScope.assignedSites.includes(s.name)}
                            onChange={() => toggleScopeItem(setEditScope, 'assignedSites', s.name)}
                          />
                          Site: {s.name}
                        </label>
                      ))}
                      {org.regions.map((r) => (
                        <label key={r} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={editScope.assignedRegions.includes(r)}
                            onChange={() => toggleScopeItem(setEditScope, 'assignedRegions', r)}
                          />
                          Region: {r}
                        </label>
                      ))}
                      {overview.projects.map((p) => (
                        <label key={p.id} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={editScope.assignedProjects.includes(p.id)}
                            onChange={() => toggleScopeItem(setEditScope, 'assignedProjects', p.id)}
                          />
                          Project: {p.code}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">
                        Assigned Departments Scope
                      </span>
                      <input
                        type="search"
                        value={editDeptScopeSearch}
                        onChange={(e) => setEditDeptScopeSearch(e.target.value)}
                        placeholder="Filter..."
                        className="w-28 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px]"
                      />
                    </div>
                    <div className="max-h-44 space-y-2 overflow-y-auto rounded border border-slate-200 bg-white p-2">
                      {orderedGroups.map((grp) => {
                        const q = editDeptScopeSearch.trim().toLowerCase();
                        const groupDepts = activeDepartmentsList.filter(
                          (d) =>
                            (d.groupId || 'grp-general') === grp.id &&
                            (!q ||
                              d.name.toLowerCase().includes(q) ||
                              grp.name.toLowerCase().includes(q)),
                        );
                        if (groupDepts.length === 0) return null;
                        return (
                          <div key={grp.id}>
                            <div className="mb-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                              {grp.name}
                            </div>
                            <div className="space-y-1 pl-1">
                              {groupDepts.map((d) => (
                                <label key={d.id} className="flex items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={editScope.assignedDepartments.includes(d.name)}
                                    onChange={() =>
                                      toggleScopeItem(setEditScope, 'assignedDepartments', d.name)
                                    }
                                  />
                                  <span>{d.name}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="min-h-[40px] rounded-lg border border-slate-300 px-4 font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmModal({
                      kind: 'access_change',
                      user: editingUser,
                      draft: {
                        displayLabel: editLabel,
                        department: editDepartment,
                        site: editSite,
                        jobRole: editJobRole,
                        accessLevel: editAccess,
                        scope: editScope,
                        adminRights: editAccess === 'admin' ? editRights : null,
                      },
                    })
                  }
                  className="min-h-[40px] rounded-lg bg-slate-900 px-4 font-semibold text-white"
                >
                  Review &amp; Confirm Changes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Rename Group Modal */}
      {editingGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setActionErr(null);
              try {
                await adminUpdateDepartmentGroup(editingGroup.id, { name: editGroupName });
                setStatusMsg(`Renamed group "${editingGroup.name}" → "${editGroupName.toUpperCase()}" (zero data loss).`);
                setEditingGroup(null);
                load();
                onOrgUpdated();
              } catch (err) {
                setActionErr(err instanceof Error ? err.message : 'Unable to rename group.');
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Rename Department Group</h3>
              <button type="button" onClick={() => setEditingGroup(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              All member departments, dropdown headings, and analytics rollups update automatically with zero data loss.
            </p>
            <input
              required
              value={editGroupName}
              onChange={(e) => setEditGroupName(e.target.value)}
              className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-xs uppercase"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingGroup(null)}
                className="min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[38px] rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white"
              >
                Save Group Name
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Merge Group Modal */}
      {mergingGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!mergeGroupTargetId) return;
              setBusy(true);
              setActionErr(null);
              try {
                const res = await adminMergeDepartmentGroups({
                  sourceGroupId: mergingGroup.id,
                  targetGroupId: mergeGroupTargetId,
                });
                setStatusMsg(
                  `Merged group "${mergingGroup.name}" → "${res.targetGroup.name}" with zero data loss.`,
                );
                setMergingGroup(null);
                load();
                onOrgUpdated();
              } catch (err) {
                setActionErr(err instanceof Error ? err.message : 'Unable to merge groups.');
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Merge Group: {mergingGroup.name}
            </h3>
            <p className="text-xs text-slate-600">
              Every department and pending request under <strong>{mergingGroup.name}</strong> moves seamlessly to the target group without losing any users or survey responses.
            </p>
            <select
              required
              value={mergeGroupTargetId}
              onChange={(e) => setMergeGroupTargetId(e.target.value)}
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
            >
              {orderedGroups
                .filter((g) => g.id !== mergingGroup.id && g.active)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMergingGroup(null)}
                className="min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !mergeGroupTargetId}
                className="min-h-[38px] rounded-lg bg-indigo-700 px-4 text-xs font-semibold text-white hover:bg-indigo-800"
              >
                Confirm Group Merge
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit / Rename / Move Group Department Modal */}
      {editingDept && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setActionErr(null);
              try {
                await adminUpdateDepartment(editingDept.id, {
                  name: editDeptNameVal,
                  shortName: editDeptShortVal,
                  groupId: editDeptGroupVal,
                  headcount: editDeptHcVal,
                });
                setStatusMsg(
                  `Updated department "${editingDept.name}" → "${editDeptNameVal}" across users, scopes, and responses (zero data loss).`,
                );
                setEditingDept(null);
                load();
                onOrgUpdated();
              } catch (err) {
                setActionErr(err instanceof Error ? err.message : 'Unable to update department.');
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xl text-xs"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Edit / Rename Department — {editingDept.name}
            </h3>
            <p className="text-slate-600">
              Renaming propagates cleanly to all employee profiles, manager scopes, survey analytics, actions, and initiatives.
            </p>
            <div>
              <label className="block font-semibold text-slate-700">Department Name</label>
              <input
                required
                value={editDeptNameVal}
                onChange={(e) => setEditDeptNameVal(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3"
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className="block font-semibold text-slate-700">Short Name</label>
                <input
                  required
                  value={editDeptShortVal}
                  onChange={(e) => setEditDeptShortVal(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Headcount</label>
                <input
                  type="number"
                  min={1}
                  value={editDeptHcVal}
                  onChange={(e) => setEditDeptHcVal(Math.max(1, Number(e.target.value) || 25))}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700">Group Heading</label>
              <select
                value={editDeptGroupVal}
                onChange={(e) => setEditDeptGroupVal(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5"
              >
                {orderedGroups.filter((g) => g.active).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingDept(null)}
                className="min-h-[38px] rounded-lg border border-slate-300 px-3 font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[38px] rounded-lg bg-slate-900 px-4 font-semibold text-white"
              >
                Save Department
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Zero-Loss Merge Department Modal */}
      {mergingDept && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!mergeDeptTargetId) return;
              setBusy(true);
              setActionErr(null);
              try {
                const res = await adminMergeDepartments({
                  sourceDepartmentIds: [mergingDept.id],
                  targetDepartmentId: mergeDeptTargetId,
                });
                setStatusMsg(
                  `Merged "${mergingDept.name}" → "${res.targetDepartment.name}" with all users, scopes, and responses preserved cleanly.`,
                );
                setMergingDept(null);
                load();
                onOrgUpdated();
              } catch (err) {
                setActionErr(err instanceof Error ? err.message : 'Unable to merge departments.');
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xl text-xs"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Merge Department — {mergingDept.name}
            </h3>
            <p className="text-slate-600">
              Zero-loss merge: all users, manager scopes, survey responses, actions, and initiatives currently mapped to <strong>{mergingDept.name}</strong> will transfer automatically to the target department.
            </p>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Target Department</label>
              <select
                required
                value={mergeDeptTargetId}
                onChange={(e) => setMergeDeptTargetId(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2.5"
              >
                {overview.departments
                  .filter((d) => d.id !== mergingDept.id && d.active)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      [{d.groupName}] {d.name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMergingDept(null)}
                className="min-h-[38px] rounded-lg border border-slate-300 px-3 font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !mergeDeptTargetId}
                className="min-h-[38px] rounded-lg bg-indigo-700 px-4 font-semibold text-white hover:bg-indigo-800"
              >
                Confirm Zero-Loss Merge
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Temporary Password Modal */}
      {resetPassUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleResetPasswordSubmit}
            className="w-full max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
          >
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <KeyRound className="h-4 w-4 text-amber-600" />
              Issue Temporary Password — {resetPassUser.employeeCode}
            </h3>
            <p className="text-xs text-slate-600">
              Clears any 15-minute lockout, invalidates active sessions, and forces password change at next sign-in. Minimum{' '}
              <strong>{minPasswordLengthForRole(resetPassUser.accessLevel)} characters</strong>.
            </p>
            <input
              type="password"
              required
              minLength={minPasswordLengthForRole(resetPassUser.accessLevel)}
              value={tempResetPassword}
              onChange={(e) => setTempResetPassword(e.target.value)}
              placeholder={`Temporary password (min ${minPasswordLengthForRole(resetPassUser.accessLevel)} chars)`}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetPassUser(null)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white"
              >
                {busy ? 'Issuing...' : 'Issue Temporary Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Explicit Confirmation Modal for Deactivation, Access Changes, Force Logout & TOTP Reset */}
      {confirmModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              {confirmModal.kind === 'deactivate' ? (
                <UserX className="h-5 w-5 text-rose-600" />
              ) : confirmModal.kind === 'force_logout' ? (
                <LogOut className="h-5 w-5 text-amber-600" />
              ) : confirmModal.kind === 'reset_totp' ? (
                <RefreshCw className="h-5 w-5 text-amber-600" />
              ) : (
                <ShieldCheck className="h-5 w-5 text-teal-600" />
              )}
              Confirm Privileged Action
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              {confirmModal.kind === 'deactivate' &&
                (confirmModal.nextActive
                  ? `Reactivate account ${confirmModal.user.employeeCode} (${confirmModal.user.displayLabel})?`
                  : `Deactivate account ${confirmModal.user.employeeCode} (${confirmModal.user.displayLabel}) and terminate active sessions immediately?`)}
              {confirmModal.kind === 'access_change' &&
                `Confirm updating access for ${confirmModal.user.employeeCode} to "${ACCESS_LEVEL_LABELS[confirmModal.draft.accessLevel]}"? Any active session will be signed out so the new permission takes effect immediately.`}
              {confirmModal.kind === 'reset_totp' &&
                `Reset Authenticator App (TOTP) enrollment for ${confirmModal.user.employeeCode}? They will scan a new QR code on next login.`}
              {confirmModal.kind === 'force_logout' &&
                `Force-logout all active sessions for ${confirmModal.user.employeeCode}?`}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                id="confirm-admin-action-btn"
                disabled={busy}
                onClick={handleConfirmAction}
                className={`min-h-[40px] rounded-lg px-4 text-xs font-semibold text-white ${
                  confirmModal.kind === 'deactivate' && !confirmModal.nextActive
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {busy ? 'Applying...' : 'Confirm & Apply'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
