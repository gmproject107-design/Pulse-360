import type {
  AccessLevel,
  AccessMatrixRow,
  AccessScope,
  AdminRights,
  HRActionItem,
  MfaPolicy,
  Region,
  ScreenId,
  ShiftAlert,
  SurveyRecord,
  UserSessionProfile,
} from '../shared/types.ts';

export const ACCESS_LEVEL_LABELS: Record<AccessLevel, string> = {
  employee_worker: 'Employee / Worker',
  site_manager: 'Site Manager',
  dept_manager: 'Department Manager / Head',
  project_manager: 'Project Manager / Director',
  regional_manager: 'Regional Manager',
  cxo_director: 'CXO / Directors',
  hse_head: 'HSE Head',
  hr_site_partner: 'HR Site Partner',
  hr_analyst: 'HR Head / Analyst',
  admin: 'Admin (Limited)',
  auditor: 'Auditor',
  super_admin: 'Super Admin',
};

export const FULL_ADMIN_RIGHTS: AdminRights = {
  manageUsers: true,
  resetPasswordsAndMfa: true,
  assignAccessAndScope: true,
  manageOrgStructure: true,
  manageSurveySettings: true,
  raiseMinGroupSize: true,
  viewAuditLogs: true,
};

export const DEFAULT_LIMITED_ADMIN_RIGHTS: AdminRights = {
  manageUsers: true,
  resetPasswordsAndMfa: true,
  assignAccessAndScope: false,
  manageOrgStructure: false,
  manageSurveySettings: false,
  raiseMinGroupSize: false,
  viewAuditLogs: false,
};

export const ACCESS_MATRIX: AccessMatrixRow[] = [
  {
    accessLevel: 'employee_worker',
    label: '1. Employee / Worker',
    submitSurvey: true,
    readPrivacyGuide: true,
    viewOwnSiteAggregates: false,
    viewOwnDeptAggregates: false,
    viewOwnProjectAggregates: false,
    viewOwnRegionAggregates: false,
    viewCompanyAggregates: false,
    viewHseSafetyWelfareCrossSite: false,
    viewAlerts: false,
    validateAiCommentsNoMetadata: false,
    manageActions: false,
    exportReports: false,
    manageOrgUsersSettings: false,
    viewAuditGovernanceLogs: false,
    viewRawCommentsWithMetadata: false,
    mfaRequired: false,
  },
  {
    accessLevel: 'site_manager',
    label: '2. Site Manager',
    submitSurvey: true,
    readPrivacyGuide: true,
    viewOwnSiteAggregates: true,
    viewOwnDeptAggregates: false,
    viewOwnProjectAggregates: false,
    viewOwnRegionAggregates: false,
    viewCompanyAggregates: false,
    viewHseSafetyWelfareCrossSite: false,
    viewAlerts: false,
    validateAiCommentsNoMetadata: false,
    manageActions: true,
    exportReports: false,
    manageOrgUsersSettings: false,
    viewAuditGovernanceLogs: false,
    viewRawCommentsWithMetadata: false,
    mfaRequired: true,
  },
  {
    accessLevel: 'dept_manager',
    label: '3. Department Manager / Head',
    submitSurvey: true,
    readPrivacyGuide: true,
    viewOwnSiteAggregates: false,
    viewOwnDeptAggregates: true,
    viewOwnProjectAggregates: false,
    viewOwnRegionAggregates: false,
    viewCompanyAggregates: false,
    viewHseSafetyWelfareCrossSite: false,
    viewAlerts: false,
    validateAiCommentsNoMetadata: false,
    manageActions: true,
    exportReports: false,
    manageOrgUsersSettings: false,
    viewAuditGovernanceLogs: false,
    viewRawCommentsWithMetadata: false,
    mfaRequired: true,
  },
  {
    accessLevel: 'project_manager',
    label: '4. Project Manager / Director',
    submitSurvey: true,
    readPrivacyGuide: true,
    viewOwnSiteAggregates: false,
    viewOwnDeptAggregates: false,
    viewOwnProjectAggregates: true,
    viewOwnRegionAggregates: false,
    viewCompanyAggregates: false,
    viewHseSafetyWelfareCrossSite: false,
    viewAlerts: false,
    validateAiCommentsNoMetadata: false,
    manageActions: true,
    exportReports: false,
    manageOrgUsersSettings: false,
    viewAuditGovernanceLogs: false,
    viewRawCommentsWithMetadata: false,
    mfaRequired: true,
  },
  {
    accessLevel: 'regional_manager',
    label: '5. Regional Manager',
    submitSurvey: true,
    readPrivacyGuide: true,
    viewOwnSiteAggregates: false,
    viewOwnDeptAggregates: false,
    viewOwnProjectAggregates: false,
    viewOwnRegionAggregates: true,
    viewCompanyAggregates: false,
    viewHseSafetyWelfareCrossSite: false,
    viewAlerts: false,
    validateAiCommentsNoMetadata: false,
    manageActions: true,
    exportReports: false,
    manageOrgUsersSettings: false,
    viewAuditGovernanceLogs: false,
    viewRawCommentsWithMetadata: false,
    mfaRequired: true,
  },
  {
    accessLevel: 'cxo_director',
    label: '6. CXO / Directors',
    submitSurvey: true,
    readPrivacyGuide: true,
    viewOwnSiteAggregates: true,
    viewOwnDeptAggregates: true,
    viewOwnProjectAggregates: true,
    viewOwnRegionAggregates: true,
    viewCompanyAggregates: true,
    viewHseSafetyWelfareCrossSite: false,
    viewAlerts: false,
    validateAiCommentsNoMetadata: false,
    manageActions: true,
    exportReports: true,
    manageOrgUsersSettings: false,
    viewAuditGovernanceLogs: false,
    viewRawCommentsWithMetadata: false,
    mfaRequired: true,
  },
  {
    accessLevel: 'hse_head',
    label: '7. HSE Head',
    submitSurvey: true,
    readPrivacyGuide: true,
    viewOwnSiteAggregates: false,
    viewOwnDeptAggregates: true,
    viewOwnProjectAggregates: false,
    viewOwnRegionAggregates: false,
    viewCompanyAggregates: false,
    viewHseSafetyWelfareCrossSite: true,
    viewAlerts: true,
    validateAiCommentsNoMetadata: false,
    manageActions: true,
    exportReports: true,
    manageOrgUsersSettings: false,
    viewAuditGovernanceLogs: false,
    viewRawCommentsWithMetadata: false,
    mfaRequired: true,
  },
  {
    accessLevel: 'hr_site_partner',
    label: '8. HR Site Partner',
    submitSurvey: true,
    readPrivacyGuide: true,
    viewOwnSiteAggregates: true,
    viewOwnDeptAggregates: false,
    viewOwnProjectAggregates: false,
    viewOwnRegionAggregates: false,
    viewCompanyAggregates: false,
    viewHseSafetyWelfareCrossSite: false,
    viewAlerts: true,
    validateAiCommentsNoMetadata: false,
    manageActions: true,
    exportReports: false,
    manageOrgUsersSettings: false,
    viewAuditGovernanceLogs: false,
    viewRawCommentsWithMetadata: false,
    mfaRequired: true,
  },
  {
    accessLevel: 'hr_analyst',
    label: '9. HR Head / Analyst',
    submitSurvey: true,
    readPrivacyGuide: true,
    viewOwnSiteAggregates: true,
    viewOwnDeptAggregates: true,
    viewOwnProjectAggregates: true,
    viewOwnRegionAggregates: true,
    viewCompanyAggregates: true,
    viewHseSafetyWelfareCrossSite: true,
    viewAlerts: true,
    validateAiCommentsNoMetadata: true,
    manageActions: true,
    exportReports: true,
    manageOrgUsersSettings: false,
    viewAuditGovernanceLogs: false,
    viewRawCommentsWithMetadata: false,
    mfaRequired: true,
  },
  {
    accessLevel: 'admin',
    label: '10. Admin (Limited Rights)',
    submitSurvey: false,
    readPrivacyGuide: true,
    viewOwnSiteAggregates: false,
    viewOwnDeptAggregates: false,
    viewOwnProjectAggregates: false,
    viewOwnRegionAggregates: false,
    viewCompanyAggregates: false,
    viewHseSafetyWelfareCrossSite: false,
    viewAlerts: false,
    validateAiCommentsNoMetadata: false,
    manageActions: false,
    exportReports: false,
    manageOrgUsersSettings: true,
    viewAuditGovernanceLogs: false,
    viewRawCommentsWithMetadata: false,
    mfaRequired: true,
  },
  {
    accessLevel: 'auditor',
    label: '11. Auditor',
    submitSurvey: false,
    readPrivacyGuide: true,
    viewOwnSiteAggregates: false,
    viewOwnDeptAggregates: false,
    viewOwnProjectAggregates: false,
    viewOwnRegionAggregates: false,
    viewCompanyAggregates: false,
    viewHseSafetyWelfareCrossSite: false,
    viewAlerts: false,
    validateAiCommentsNoMetadata: false,
    manageActions: false,
    exportReports: false,
    manageOrgUsersSettings: false,
    viewAuditGovernanceLogs: true,
    viewRawCommentsWithMetadata: false,
    mfaRequired: true,
  },
  {
    accessLevel: 'super_admin',
    label: '12. Super Admin',
    submitSurvey: false,
    readPrivacyGuide: true,
    viewOwnSiteAggregates: true,
    viewOwnDeptAggregates: true,
    viewOwnProjectAggregates: true,
    viewOwnRegionAggregates: true,
    viewCompanyAggregates: true,
    viewHseSafetyWelfareCrossSite: true,
    viewAlerts: true,
    validateAiCommentsNoMetadata: false,
    manageActions: true,
    exportReports: true,
    manageOrgUsersSettings: true,
    viewAuditGovernanceLogs: true,
    viewRawCommentsWithMetadata: false,
    mfaRequired: false,
  },
];

export const SCREEN_PERMISSIONS: Record<AccessLevel, ScreenId[]> = {
  employee_worker: ['survey', 'governance', 'access_matrix'],
  site_manager: ['survey', 'dashboard', 'actions', 'governance', 'access_matrix'],
  dept_manager: ['survey', 'dashboard', 'actions', 'governance', 'access_matrix'],
  project_manager: ['survey', 'dashboard', 'actions', 'governance', 'access_matrix'],
  regional_manager: ['survey', 'dashboard', 'actions', 'governance', 'access_matrix'],
  cxo_director: ['survey', 'dashboard', 'actions', 'reports', 'governance', 'access_matrix'],
  hse_head: ['survey', 'dashboard', 'alerts', 'actions', 'reports', 'governance', 'access_matrix'],
  hr_site_partner: ['survey', 'dashboard', 'alerts', 'actions', 'governance', 'access_matrix'],
  hr_analyst: [
    'survey',
    'dashboard',
    'alerts',
    'validation',
    'actions',
    'reports',
    'governance',
    'access_matrix',
  ],
  admin: ['admin', 'access_matrix', 'governance'],
  auditor: ['auditor', 'access_matrix', 'governance'],
  super_admin: [
    'dashboard',
    'alerts',
    'actions',
    'reports',
    'admin',
    'security',
    'auditor',
    'access_matrix',
    'governance',
  ],
};

export const DEFAULT_MFA_POLICY: MfaPolicy = {
  superAdmin: false,
  otherAdmins: true,
  hr: true,
  leadership: true,
  auditor: true,
};

export function getMfaPolicyKeyForRole(level: AccessLevel): keyof MfaPolicy | null {
  switch (level) {
    case 'super_admin':
      return 'superAdmin';
    case 'admin':
      return 'otherAdmins';
    case 'hr_analyst':
    case 'hr_site_partner':
      return 'hr';
    case 'auditor':
      return 'auditor';
    case 'site_manager':
    case 'dept_manager':
    case 'project_manager':
    case 'regional_manager':
    case 'cxo_director':
    case 'hse_head':
      return 'leadership';
    case 'employee_worker':
    default:
      return null;
  }
}

export function requiresAuthenticatorApp(
  level: AccessLevel,
  policy: MfaPolicy = DEFAULT_MFA_POLICY,
): boolean {
  const key = getMfaPolicyKeyForRole(level);
  if (!key) return false;
  return Boolean(policy[key]);
}

export const requiresMfa = requiresAuthenticatorApp;

export function buildDynamicAccessMatrix(
  policy: MfaPolicy = DEFAULT_MFA_POLICY,
): AccessMatrixRow[] {
  return ACCESS_MATRIX.map((row) => ({
    ...row,
    mfaRequired: requiresAuthenticatorApp(row.accessLevel, policy),
  }));
}

export function minPasswordLengthForRole(level: AccessLevel): number {
  return level === 'employee_worker' ? 8 : 12;
}

export function canViewAggregates(level: AccessLevel): boolean {
  return level !== 'employee_worker' && level !== 'admin' && level !== 'auditor';
}

export function canViewValidation(level: AccessLevel): boolean {
  return level === 'hr_analyst';
}

export function canViewAlerts(level: AccessLevel): boolean {
  return (
    level === 'hr_analyst' ||
    level === 'hr_site_partner' ||
    level === 'hse_head' ||
    level === 'super_admin'
  );
}

export function canViewReports(level: AccessLevel): boolean {
  return (
    level === 'cxo_director' ||
    level === 'hr_analyst' ||
    level === 'hse_head' ||
    level === 'super_admin'
  );
}

export function canManageActions(level: AccessLevel): boolean {
  return canViewAggregates(level);
}

export function canManageAdmin(level: AccessLevel): boolean {
  return level === 'admin' || level === 'super_admin';
}

export function hasAdminRight(
  profile: { accessLevel: AccessLevel; adminRights: AdminRights | null },
  right: keyof AdminRights,
): boolean {
  if (profile.accessLevel === 'super_admin') return true;
  if (profile.accessLevel !== 'admin') return false;
  return Boolean(profile.adminRights?.[right]);
}

export function canViewAuditLogs(level: AccessLevel, adminRights?: AdminRights | null): boolean {
  if (level === 'auditor' || level === 'super_admin') return true;
  if (level === 'admin') return Boolean(adminRights?.viewAuditLogs);
  return false;
}

export function resolveAllowedScreens(
  accessLevel: AccessLevel,
  adminRights: AdminRights | null,
): ScreenId[] {
  const base = [...SCREEN_PERMISSIONS[accessLevel]];
  if (accessLevel === 'admin' && adminRights?.viewAuditLogs && !base.includes('auditor')) {
    return ['admin', 'auditor', 'access_matrix', 'governance'];
  }
  return base;
}

export function buildUserSessionProfile(params: {
  uid: string;
  employeeCode: string;
  displayLabel: string;
  department?: string;
  site?: string;
  jobRole: string;
  accessLevel: AccessLevel;
  scope: AccessScope;
  adminRights: AdminRights | null;
  authMethod: UserSessionProfile['authMethod'];
  mfaVerified: boolean;
  totpVerified?: boolean;
  sharedDeviceMode?: boolean;
}): UserSessionProfile {
  const effectiveRights =
    params.accessLevel === 'super_admin'
      ? FULL_ADMIN_RIGHTS
      : params.accessLevel === 'admin'
      ? params.adminRights ?? DEFAULT_LIMITED_ADMIN_RIGHTS
      : null;
  const totpVerified = params.totpVerified ?? params.mfaVerified;
  const resolvedDepartment =
    params.department?.trim() ||
    params.scope.assignedDepartments[0] ||
    (params.accessLevel === 'super_admin' || params.accessLevel === 'admin'
      ? 'IT'
      : 'Construction/Execution');
  const resolvedSite =
    params.site?.trim() ||
    params.scope.assignedSites[0] ||
    'Mumbai Head Office';
  return {
    uid: params.uid,
    employeeCode: params.employeeCode,
    displayLabel: params.displayLabel,
    department: resolvedDepartment,
    site: resolvedSite,
    jobRole: params.jobRole,
    accessLevel: params.accessLevel,
    scope: params.scope,
    adminRights: effectiveRights,
    authMethod: params.authMethod,
    mfaVerified: params.mfaVerified,
    totpVerified,
    allowedScreens: resolveAllowedScreens(params.accessLevel, effectiveRights),
    canViewCommentsValidation: canViewValidation(params.accessLevel),
    canViewAggregates: canViewAggregates(params.accessLevel),
    isHseThemeScoped: params.accessLevel === 'hse_head',
    sharedDeviceMode: Boolean(params.sharedDeviceMode),
  };
}

export function describeUserScope(profile: {
  accessLevel: AccessLevel;
  scope: AccessScope;
}): string {
  const { accessLevel, scope } = profile;
  switch (accessLevel) {
    case 'employee_worker':
      return 'Survey & Privacy Notice Only';
    case 'site_manager':
      return scope.assignedSites.length
        ? `Site Scope: ${scope.assignedSites.join(', ')}`
        : 'Assigned Site Scope (None Assigned)';
    case 'dept_manager': {
      const deptPart = scope.assignedDepartments.length
        ? scope.assignedDepartments.join(', ')
        : 'None Assigned';
      const sitePart = scope.assignedSites.length
        ? ` across ${scope.assignedSites.length} permitted site(s)`
        : '';
      return `Department Scope: ${deptPart}${sitePart}`;
    }
    case 'project_manager':
      return scope.assignedProjects.length
        ? `Project Scope: ${scope.assignedProjects.join(', ')}`
        : 'Assigned Project Scope (None Assigned)';
    case 'regional_manager':
      return scope.assignedRegions.length
        ? `Region Scope: ${scope.assignedRegions.join(', ')}`
        : 'Assigned Region Scope (None Assigned)';
    case 'cxo_director':
      return 'Company-Wide Aggregates & Reports';
    case 'hse_head':
      return 'HSE Department + Cross-Site Safety & Welfare Aggregates';
    case 'hr_site_partner':
      return scope.assignedSites.length
        ? `HR Site Partner Scope: ${scope.assignedSites.join(', ')}`
        : 'HR Site Partner (No Sites Assigned)';
    case 'hr_analyst':
      return 'All Company Aggregates, Alerts, Blind Validation & Reports';
    case 'admin':
      return 'Limited Organisation, User & Settings Admin (Zero Response Content)';
    case 'auditor':
      return 'Governance & Audit Logs Only (Zero Response Content)';
    case 'super_admin':
      return 'Super Admin — Full Users, Org, Survey Settings, Aggregates, Reports, Actions & Audit Logs (Zero Raw Comments)';
  }
}

export function isRecordInScope(
  record: Pick<SurveyRecord, 'site' | 'region' | 'department' | 'projectId'>,
  accessLevel: AccessLevel,
  scope: AccessScope,
): boolean {
  switch (accessLevel) {
    case 'employee_worker':
    case 'admin':
    case 'auditor':
      return false;
    case 'cxo_director':
    case 'hr_analyst':
    case 'hse_head':
    case 'super_admin':
      return true;
    case 'site_manager':
    case 'hr_site_partner':
      return scope.assignedSites.includes(record.site);
    case 'dept_manager': {
      const deptOk = scope.assignedDepartments.includes(record.department);
      const siteOk =
        scope.assignedSites.length === 0 ||
        scope.assignedSites.includes(record.site);
      return deptOk && siteOk;
    }
    case 'project_manager':
      return scope.assignedProjects.includes(record.projectId);
    case 'regional_manager':
      return scope.assignedRegions.includes(record.region);
  }
}

export function filterRecordsByAccess(
  records: SurveyRecord[],
  accessLevel: AccessLevel,
  scope: AccessScope,
): SurveyRecord[] {
  if (!canViewAggregates(accessLevel)) return [];
  return records.filter((r) => isRecordInScope(r, accessLevel, scope));
}

export function filterActionsByAccess(
  actions: HRActionItem[],
  accessLevel: AccessLevel,
  scope: AccessScope,
): HRActionItem[] {
  if (!canManageActions(accessLevel)) return [];
  if (
    accessLevel === 'cxo_director' ||
    accessLevel === 'hr_analyst' ||
    accessLevel === 'super_admin'
  ) {
    return actions;
  }
  return actions.filter((a) => {
    if (accessLevel === 'site_manager' || accessLevel === 'hr_site_partner') {
      return a.site === 'All Sites' || scope.assignedSites.includes(a.site);
    }
    if (accessLevel === 'dept_manager') {
      return (
        a.department === 'Cross-Company' ||
        scope.assignedDepartments.includes(a.department)
      );
    }
    if (accessLevel === 'project_manager') {
      return (
        a.projectId === 'All Projects' ||
        scope.assignedProjects.includes(a.projectId)
      );
    }
    if (accessLevel === 'regional_manager') {
      return (
        (a.region as string) === 'All Regions' ||
        scope.assignedRegions.includes(a.region as Region)
      );
    }
    if (accessLevel === 'hse_head') {
      return (
        a.department === 'HSE' ||
        a.department === 'Cross-Company' ||
        a.title.toLowerCase().includes('safety') ||
        a.title.toLowerCase().includes('welfare') ||
        a.title.toLowerCase().includes('ppe')
      );
    }
    return false;
  });
}

export function filterAlertsByAccess(
  alerts: ShiftAlert[],
  accessLevel: AccessLevel,
  scope: AccessScope,
): ShiftAlert[] {
  if (!canViewAlerts(accessLevel)) return [];
  if (accessLevel === 'hr_analyst' || accessLevel === 'super_admin') return alerts;
  if (accessLevel === 'hr_site_partner') {
    return alerts.filter(
      (al) =>
        al.scopeType === 'site' &&
        al.site &&
        scope.assignedSites.includes(al.site),
    );
  }
  if (accessLevel === 'hse_head') {
    return alerts.filter(
      (al) =>
        al.dimension === 'safety' ||
        al.dimension === 'welfareFacilities' ||
        al.dimension === 'siteConditions' ||
        al.groupName === 'HSE',
    );
  }
  return [];
}
