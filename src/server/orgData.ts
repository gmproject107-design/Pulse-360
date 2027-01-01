import type {
  Department,
  DepartmentConfig,
  DepartmentGroupConfig,
  DimensionKey,
  JobRole,
  JobRoleConfig,
  ProjectConfig,
  Region,
  ReminderConfig,
  SiteConfig,
  SiteName,
  StaffCategory,
  SupportedLanguage,
  SurveyCycleConfig,
  SurveyQuestionConfig,
} from '../shared/types.ts';

export const REGIONS: Region[] = ['West', 'North', 'East', 'South', 'North-East'];

export const INITIAL_DEPARTMENT_GROUPS: DepartmentGroupConfig[] = [
  { id: 'grp-leadership-governance', name: 'LEADERSHIP & GOVERNANCE', sortOrder: 1, active: true },
  { id: 'grp-business', name: 'BUSINESS', sortOrder: 2, active: true },
  { id: 'grp-engineering', name: 'ENGINEERING', sortOrder: 3, active: true },
  { id: 'grp-project-delivery', name: 'PROJECT DELIVERY', sortOrder: 4, active: true },
  { id: 'grp-supply-chain', name: 'SUPPLY CHAIN', sortOrder: 5, active: true },
  { id: 'grp-site-execution', name: 'SITE EXECUTION', sortOrder: 6, active: true },
  { id: 'grp-quality-safety', name: 'QUALITY & SAFETY', sortOrder: 7, active: true },
  { id: 'grp-completion-services', name: 'COMPLETION & SERVICES', sortOrder: 8, active: true },
  { id: 'grp-finance', name: 'FINANCE', sortOrder: 9, active: true },
  { id: 'grp-people', name: 'PEOPLE', sortOrder: 10, active: true },
  { id: 'grp-support', name: 'SUPPORT', sortOrder: 11, active: true },
];

const GROUP_BY_ID = new Map(INITIAL_DEPARTMENT_GROUPS.map((g) => [g.id, g]));

function legacyDept(
  id: string,
  name: Department | string,
  shortName: string,
  groupId: string,
  headcount: number,
): DepartmentConfig {
  return {
    id,
    name,
    shortName,
    groupId,
    groupName: GROUP_BY_ID.get(groupId)?.name ?? 'SUPPORT',
    headcount,
    active: true,
    mergedIntoId: null,
    mergedIntoName: null,
  };
}

export const LEGACY_INITIAL_DEPARTMENTS: DepartmentConfig[] = [
  legacyDept('dept-audit', 'Internal Audit & Compliance', 'Internal Audit', 'grp-leadership-governance', 12),
  legacyDept('dept-bdm', 'Business Development & Marketing', 'BD & Marketing', 'grp-business', 28),
  legacyDept('dept-tender', 'Tendering & Estimation', 'Tendering', 'grp-business', 34),
  legacyDept('dept-legal', 'Contracts & Legal', 'Contracts & Legal', 'grp-business', 22),
  legacyDept(
    'dept-eng',
    'Engineering & Design (Civil, Structural, Mechanical, Electrical, Instrumentation, Piping, Process, Architecture)',
    'Engineering & Design',
    'grp-engineering',
    145,
  ),
  legacyDept('dept-bim', 'BIM', 'BIM', 'grp-engineering', 32),
  legacyDept('dept-pm', 'Project Management', 'Project Mgmt', 'grp-project-delivery', 64),
  legacyDept('dept-plan', 'Planning & Project Controls', 'Planning & Controls', 'grp-project-delivery', 42),
  legacyDept('dept-qsb', 'Quantity Surveying & Billing', 'QS & Billing', 'grp-project-delivery', 40),
  legacyDept('dept-proc', 'Procurement', 'Procurement', 'grp-supply-chain', 38),
  legacyDept('dept-stores', 'Stores & Warehouse', 'Stores & Warehouse', 'grp-supply-chain', 54),
  legacyDept('dept-log', 'Logistics', 'Logistics', 'grp-supply-chain', 36),
  legacyDept('dept-const', 'Construction/Execution', 'Construction', 'grp-site-execution', 380),
  legacyDept('dept-pmv', 'Plant & Machinery', 'Plant & Machinery', 'grp-site-execution', 92),
  legacyDept('dept-qaqc', 'QA/QC', 'QA/QC', 'grp-quality-safety', 68),
  legacyDept('dept-hse', 'HSE', 'HSE', 'grp-quality-safety', 74),
  legacyDept('dept-sust', 'Sustainability', 'Sustainability', 'grp-quality-safety', 11),
  legacyDept('dept-tc', 'Testing & Commissioning', 'Testing & Comm.', 'grp-completion-services', 44),
  legacyDept('dept-om', 'Operations & Maintenance', 'O&M', 'grp-completion-services', 56),
  legacyDept('dept-fin', 'Finance & Accounts', 'Finance & Accounts', 'grp-finance', 34),
  legacyDept('dept-hr', 'HR', 'HR', 'grp-people', 30),
  legacyDept('dept-admin', 'Administration', 'Administration', 'grp-support', 28),
  legacyDept('dept-it', 'IT', 'IT', 'grp-support', 26),
  legacyDept('dept-land', 'Land & Liaison', 'Land & Liaison', 'grp-support', 14),
  legacyDept('dept-corpcomm', 'Corporate Communications', 'Corp. Comm.', 'grp-support', 10),
];

export const PRELOADED_GROUP_DEPARTMENT_NAMES: Array<{ groupId: string; names: string[] }> = [
  {
    groupId: 'grp-leadership-governance',
    names: [
      'CMD/CEO Office',
      'Corporate Strategy',
      'Company Secretarial',
      'Legal',
      'Internal Audit',
      'Vigilance & Ethics',
      'Risk Management',
      'Compliance',
      'Investor Relations',
    ],
  },
  {
    groupId: 'grp-business',
    names: [
      'Business Development',
      'Marketing',
      'Proposals',
      'Tendering & Estimation',
      'Client Relationship Management',
      'Contracts & Claims',
    ],
  },
  {
    groupId: 'grp-engineering',
    names: [
      'Engineering Management',
      'Design Management',
      'Process',
      'Civil',
      'Structural',
      'Geotechnical',
      'Architecture',
      'Mechanical',
      'Static Equipment',
      'Rotating Equipment',
      'Piping',
      'Electrical',
      'Instrumentation & Control',
      'HVAC',
      'Plumbing',
      'Fire Protection',
      'BIM & CAD',
      'Document Control',
      'R&D and Technology',
    ],
  },
  {
    groupId: 'grp-project-delivery',
    names: [
      'Project Management',
      'PMO',
      'Planning & Scheduling',
      'Cost Control',
      'Quantity Surveying & Billing',
      'Interface Management',
    ],
  },
  {
    groupId: 'grp-supply-chain',
    names: [
      'Procurement',
      'Vendor Development',
      'Expediting',
      'Inspection',
      'Subcontracts',
      'Import & Export',
      'Logistics',
      'Stores & Warehouse',
      'Material Management',
    ],
  },
  {
    groupId: 'grp-site-execution',
    names: [
      'Construction',
      'Civil Works',
      'Mechanical Erection',
      'Piping Erection',
      'Electrical & Instrumentation Erection',
      'Fabrication',
      'Welding',
      'Survey',
      'Plant & Machinery',
      'Transport & Fleet',
    ],
  },
  {
    groupId: 'grp-quality-safety',
    names: [
      'QA',
      'QC',
      'NDT',
      'Quality Systems',
      'HSE',
      'Occupational Health',
      'Environment & Sustainability',
    ],
  },
  {
    groupId: 'grp-completion-services',
    names: [
      'Pre-commissioning',
      'Commissioning',
      'Project Handover',
      'Operations & Maintenance',
      'Warranty & After-Sales',
    ],
  },
  {
    groupId: 'grp-finance',
    names: [
      'Finance',
      'Accounts',
      'Taxation',
      'Treasury',
      'Payroll',
      'Insurance',
    ],
  },
  {
    groupId: 'grp-people',
    names: [
      'HR',
      'Talent Acquisition',
      'Training & Development',
      'Employee Relations',
      'Industrial Relations & Labour Compliance',
    ],
  },
  {
    groupId: 'grp-support',
    names: [
      'Administration',
      'Facilities & Camp Management',
      'Security',
      'IT',
      'Digital Transformation & ERP',
      'Land & Liaison',
      'Corporate Communications',
      'CSR',
    ],
  },
];

export function generateShortDeptName(name: string): string {
  const clean = name.trim();
  if (clean.length <= 20) return clean;
  return `${clean.slice(0, 18).trim()}..`;
}

function slugifyDeptId(name: string): string {
  return `dept-pre-${name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')}`;
}

export function buildPreloadedTaxonomy(
  existingGroups: DepartmentGroupConfig[] = INITIAL_DEPARTMENT_GROUPS,
  existingDepartments: DepartmentConfig[] = LEGACY_INITIAL_DEPARTMENTS,
): {
  departmentGroups: DepartmentGroupConfig[];
  departments: DepartmentConfig[];
} {
  const groups: DepartmentGroupConfig[] = existingGroups.map((g) => ({ ...g }));
  const groupKeys = new Set(groups.map((g) => g.name.trim().toLowerCase()));
  const groupIds = new Set(groups.map((g) => g.id));

  for (const preGroup of INITIAL_DEPARTMENT_GROUPS) {
    const key = preGroup.name.trim().toLowerCase();
    if (!groupIds.has(preGroup.id) && !groupKeys.has(key)) {
      groups.push({ ...preGroup, sortOrder: groups.length + 1 });
      groupKeys.add(key);
      groupIds.add(preGroup.id);
    }
  }

  const groupMapById = new Map(groups.map((g) => [g.id, g]));
  const groupMapByName = new Map(groups.map((g) => [g.name.trim().toLowerCase(), g]));
  const legacyGroupByDeptName = new Map(
    LEGACY_INITIAL_DEPARTMENTS.map((d) => [d.name.trim().toLowerCase(), d.groupId]),
  );

  // Hydrate existing departments so any pre-migration row receives its groupId/groupName cleanly.
  const departments: DepartmentConfig[] = existingDepartments.map((d) => {
    const fallbackGroupId =
      d.groupId ||
      legacyGroupByDeptName.get(d.name.trim().toLowerCase()) ||
      'grp-support';
    const resolvedGroup =
      groupMapById.get(fallbackGroupId) ||
      (d.groupName ? groupMapByName.get(d.groupName.trim().toLowerCase()) : undefined) ||
      groupMapById.get('grp-support') ||
      groups[0];
    return {
      ...d,
      groupId: resolvedGroup.id,
      groupName: resolvedGroup.name,
      mergedIntoId: d.mergedIntoId ?? null,
      mergedIntoName: d.mergedIntoName ?? null,
    };
  });

  const existingDeptNames = new Set(departments.map((d) => d.name.trim().toLowerCase()));
  const existingDeptIds = new Set(departments.map((d) => d.id));

  for (const groupEntry of PRELOADED_GROUP_DEPARTMENT_NAMES) {
    const targetGroupDef = INITIAL_DEPARTMENT_GROUPS.find((g) => g.id === groupEntry.groupId);
    const resolvedGroup =
      groupMapById.get(groupEntry.groupId) ||
      (targetGroupDef ? groupMapByName.get(targetGroupDef.name.trim().toLowerCase()) : undefined) ||
      groups[0];

    for (const deptName of groupEntry.names) {
      const normalized = deptName.trim().toLowerCase();
      if (existingDeptNames.has(normalized)) continue;
      let id = slugifyDeptId(deptName);
      if (existingDeptIds.has(id)) {
        id = `${id}-${existingDeptIds.size + 1}`;
      }
      departments.push({
        id,
        name: deptName,
        shortName: generateShortDeptName(deptName),
        groupId: resolvedGroup.id,
        groupName: resolvedGroup.name,
        headcount: 15,
        active: true,
        mergedIntoId: null,
        mergedIntoName: null,
      });
      existingDeptNames.add(normalized);
      existingDeptIds.add(id);
    }
  }

  return { departmentGroups: groups, departments };
}

const INITIAL_TAXONOMY = buildPreloadedTaxonomy(INITIAL_DEPARTMENT_GROUPS, LEGACY_INITIAL_DEPARTMENTS);

export const INITIAL_DEPARTMENTS: DepartmentConfig[] = INITIAL_TAXONOMY.departments;

export const INITIAL_SITES: SiteConfig[] = [
  { id: 'site-mumbai-ho', name: 'Mumbai Head Office', region: 'West', headcount: 185, isPilot: true, active: true },
  { id: 'site-navi-mumbai', name: 'Navi Mumbai', region: 'West', headcount: 148, isPilot: true, active: true },
  { id: 'site-pune', name: 'Pune', region: 'West', headcount: 108, isPilot: false, active: true },
  { id: 'site-ahmedabad', name: 'Ahmedabad', region: 'West', headcount: 94, isPilot: false, active: true },
  { id: 'site-delhi-ncr', name: 'Delhi NCR', region: 'North', headcount: 128, isPilot: false, active: true },
  { id: 'site-jaipur', name: 'Jaipur', region: 'North', headcount: 66, isPilot: false, active: true },
  { id: 'site-lucknow', name: 'Lucknow', region: 'North', headcount: 58, isPilot: false, active: true },
  { id: 'site-kolkata', name: 'Kolkata', region: 'East', headcount: 92, isPilot: false, active: true },
  { id: 'site-bhubaneswar', name: 'Bhubaneswar', region: 'East', headcount: 48, isPilot: false, active: true },
  { id: 'site-vizag', name: 'Visakhapatnam', region: 'South', headcount: 86, isPilot: false, active: true },
  { id: 'site-hyderabad', name: 'Hyderabad', region: 'South', headcount: 124, isPilot: true, active: true },
  { id: 'site-bengaluru', name: 'Bengaluru', region: 'South', headcount: 104, isPilot: false, active: true },
  { id: 'site-chennai', name: 'Chennai', region: 'South', headcount: 96, isPilot: false, active: true },
  { id: 'site-kochi', name: 'Kochi', region: 'South', headcount: 42, isPilot: false, active: true },
  { id: 'site-guwahati', name: 'Guwahati', region: 'North-East', headcount: 35, isPilot: false, active: true },
];

export const INITIAL_PROJECTS: ProjectConfig[] = [
  { id: 'PROJ-MUM-HO', code: 'EPC-HQ-01', name: 'Mumbai Corporate Engineering & Design Centre', site: 'Mumbai Head Office', region: 'West', headcount: 185, isPilot: true, active: true },
  { id: 'PROJ-NM-01', code: 'EPC-NM-04', name: 'Navi Mumbai Elevated Metro & Terminal MEP', site: 'Navi Mumbai', region: 'West', headcount: 148, isPilot: true, active: true },
  { id: 'PROJ-HYD-01', code: 'EPC-HYD-02', name: 'Hyderabad Pharma Cleanroom & Utility EPC', site: 'Hyderabad', region: 'South', headcount: 124, isPilot: true, active: true },
  { id: 'PROJ-PUN-01', code: 'EPC-PUN-07', name: 'Pune Ring Road Flyover & Viaduct Package', site: 'Pune', region: 'West', headcount: 108, isPilot: false, active: true },
  { id: 'PROJ-AMD-01', code: 'EPC-AMD-03', name: 'Ahmedabad Solar & Substation Balance of Plant', site: 'Ahmedabad', region: 'West', headcount: 94, isPilot: false, active: true },
  { id: 'PROJ-DEL-01', code: 'EPC-DEL-09', name: 'Delhi NCR Multimodal Freight & Tunnel Works', site: 'Delhi NCR', region: 'North', headcount: 128, isPilot: false, active: true },
  { id: 'PROJ-JAI-01', code: 'EPC-JAI-05', name: 'Jaipur Water Transmission & Pumping Station', site: 'Jaipur', region: 'North', headcount: 66, isPilot: false, active: true },
  { id: 'PROJ-LKO-01', code: 'EPC-LKO-06', name: 'Lucknow Urban Expressway Structures Pkg-2', site: 'Lucknow', region: 'North', headcount: 58, isPilot: false, active: true },
  { id: 'PROJ-CCU-01', code: 'EPC-KOL-08', name: 'Kolkata Riverfront Intermodal Depot EPC', site: 'Kolkata', region: 'East', headcount: 92, isPilot: false, active: true },
  { id: 'PROJ-BBI-01', code: 'EPC-BBI-02', name: 'Bhubaneswar Industrial Corridor Piping & Civil', site: 'Bhubaneswar', region: 'East', headcount: 48, isPilot: false, active: true },
  { id: 'PROJ-VTZ-01', code: 'EPC-VTZ-11', name: 'Visakhapatnam Marine Jetty & Tank Farm', site: 'Visakhapatnam', region: 'South', headcount: 86, isPilot: false, active: true },
  { id: 'PROJ-BLR-01', code: 'EPC-BLR-12', name: 'Bengaluru Data Centre Campus Civil & MEP', site: 'Bengaluru', region: 'South', headcount: 104, isPilot: false, active: true },
  { id: 'PROJ-MAA-01', code: 'EPC-CHN-10', name: 'Chennai Coastal Desalination Intake & Plant', site: 'Chennai', region: 'South', headcount: 96, isPilot: false, active: true },
  { id: 'PROJ-COK-01', code: 'EPC-KOC-03', name: 'Kochi Petrochemical Offsite Pipe Rack', site: 'Kochi', region: 'South', headcount: 42, isPilot: false, active: true },
  { id: 'PROJ-GAU-01', code: 'EPC-GUW-01', name: 'Guwahati River Bridge Approach & Geotechnical', site: 'Guwahati', region: 'North-East', headcount: 35, isPilot: false, active: true },
];

export const JOB_ROLES: JobRole[] = [
  'CMD/CEO',
  'Directors',
  'VP',
  'General Manager',
  'Department Head',
  'Project Director',
  'Project Manager',
  'Regional Manager',
  'Site/Construction Manager',
  'Deputy Manager',
  'Assistant Manager',
  'Senior Engineer',
  'Engineer',
  'Junior Engineer',
  'GET',
  'Supervisor',
  'Foreman',
  'Surveyor',
  'Draughtsman',
  'Safety Officer',
  'Officer',
  'Executive',
  'Technician',
  'Operator',
  'Skilled Worker',
  'Unskilled Worker',
  'Subcontractor Staff',
  'Intern',
  'IT Admin',
];

export const STAFF_CATEGORIES: StaffCategory[] = [
  'Permanent Staff',
  'GET / Trainee / Intern',
  'Fixed-Term Contract',
  'Skilled / Unskilled Worker',
  'Subcontractor Staff',
];

export const DIMENSION_LABELS: Record<DimensionKey, string> = {
  workload: 'Workload',
  leadershipCommunication: 'Leadership Communication',
  organisationalChange: 'Organisational Change',
  recognition: 'Recognition',
  siteConditions: 'Site Conditions',
  safety: 'Safety',
  welfareFacilities: 'Welfare Facilities (Accommodation, Food, Water, Toilets, Transport)',
  toolsMaterialAvailability: 'Tools & Material Availability',
  wagePaymentTimeliness: 'Wage & Payment Timeliness',
  careerGrowth: 'Career Growth',
  overallEngagement: 'Overall Engagement',
};

export const SHORT_DIMENSION_LABELS: Record<DimensionKey, string> = {
  workload: 'Workload',
  leadershipCommunication: 'Leadership Comm.',
  organisationalChange: 'Org. Change',
  recognition: 'Recognition',
  siteConditions: 'Site Conditions',
  safety: 'Safety',
  welfareFacilities: 'Welfare Facilities',
  toolsMaterialAvailability: 'Tools & Materials',
  wagePaymentTimeliness: 'Wage Timeliness',
  careerGrowth: 'Career Growth',
  overallEngagement: 'Overall Engagement',
};

export const ALL_DIMENSIONS: DimensionKey[] = [
  'workload',
  'leadershipCommunication',
  'organisationalChange',
  'recognition',
  'siteConditions',
  'safety',
  'welfareFacilities',
  'toolsMaterialAvailability',
  'wagePaymentTimeliness',
  'careerGrowth',
  'overallEngagement',
];

export const DRIVER_DIMENSIONS: DimensionKey[] = ALL_DIMENSIONS.filter(
  (d) => d !== 'overallEngagement',
);

export const LANGUAGES: Array<{
  code: SupportedLanguage;
  name: string;
  nativeName: string;
  speechLocale: string;
}> = [
  { code: 'en', name: 'English', nativeName: 'English', speechLocale: 'en-IN' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', speechLocale: 'hi-IN' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', speechLocale: 'mr-IN' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', speechLocale: 'gu-IN' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', speechLocale: 'ta-IN' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', speechLocale: 'te-IN' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', speechLocale: 'kn-IN' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', speechLocale: 'ml-IN' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', speechLocale: 'bn-IN' },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ', speechLocale: 'or-IN' },
];

export const SITE_TO_REGION: Record<string, Region> = Object.fromEntries(
  INITIAL_SITES.map((s) => [s.name, s.region]),
) as Record<string, Region>;

export const PILOT_SITES: SiteName[] = [
  'Mumbai Head Office',
  'Navi Mumbai',
  'Hyderabad',
];

export const ALLOWED_THEMES = [
  'Safety & PPE Compliance',
  'Welfare, Mess & Transport',
  'Tools, P&M & Material Availability',
  'Wage & Overtime Timeliness',
  'Workload & Shift Pacing',
  'Site & Camp Conditions',
  'Leadership & Site Communication',
  'Recognition & Career Growth',
  'Engineering & Change Coordination',
];

export const SAFETY_WELFARE_THEMES = new Set([
  'Safety & PPE Compliance',
  'Welfare, Mess & Transport',
  'Site & Camp Conditions',
]);

export const INITIAL_JOB_ROLES: JobRoleConfig[] = JOB_ROLES.map((name, idx) => ({
  id: `role-${idx + 1}`,
  name,
  active: true,
}));

export const INITIAL_SURVEY_QUESTIONS: SurveyQuestionConfig[] = ALL_DIMENSIONS.map((id) => ({
  id,
  label: DIMENSION_LABELS[id],
  prompt: `Rate ${DIMENSION_LABELS[id]} at your site or office over the current period (1 = Strongly Disagree, 5 = Strongly Agree).`,
  active: true,
}));

const MONTH_SHORT_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const MONTH_LONG_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function formatMonthLabel(yyyyMm: string, style: 'short' | 'long' = 'short'): string {
  const match = /^(\d{4})-(\d{2})$/.exec(yyyyMm);
  if (!match) return yyyyMm;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return yyyyMm;
  return `${(style === 'long' ? MONTH_LONG_NAMES : MONTH_SHORT_NAMES)[monthIdx]} ${year}`;
}

export function buildDefaultSurveyCycles(now = new Date()): SurveyCycleConfig[] {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const mm = String(m + 1).padStart(2, '0');
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const monthSlug = `${y}-${mm}`;

  const dayOfWeek = now.getUTCDay();
  const diffToMon = (dayOfWeek + 6) % 7;
  const weekStart = new Date(now.getTime() - diffToMon * 86400000);
  const weekEnd = new Date(weekStart.getTime() + 6 * 86400000);

  return [
    {
      id: `cycle-${monthSlug}-monthly`,
      name: `${formatMonthLabel(monthSlug, 'long')} Monthly Pulse`,
      cadence: 'monthly',
      startDate: `${monthSlug}-01`,
      endDate: `${monthSlug}-${String(lastDay).padStart(2, '0')}`,
      active: true,
    },
    {
      id: 'cycle-current-weekly',
      name: 'Weekly Site Safety & Welfare Check-In',
      cadence: 'weekly',
      startDate: weekStart.toISOString().slice(0, 10),
      endDate: weekEnd.toISOString().slice(0, 10),
      active: true,
    },
  ];
}

export const INITIAL_SURVEY_CYCLES: SurveyCycleConfig[] = buildDefaultSurveyCycles();

export const INITIAL_REMINDER_CONFIG: ReminderConfig = {
  enabled: true,
  cadence: 'weekly',
  scheduleLabel: 'Every Friday 10:00 AM IST & Monthly 25th',
  channelNotice: 'Muster-roll QR boards & site supervisor toolbox briefing (non-targeted)',
  messageTemplate:
    'Pulse360 check-in is open. Feedback takes 90 seconds, is strictly voluntary, and no response is ever linked to your Employee Code.',
};

export function getShortDeptName(
  dept: Department | string,
  departmentsList: DepartmentConfig[] = INITIAL_DEPARTMENTS,
): string {
  const found = departmentsList.find((d) => d.name === dept) ?? INITIAL_DEPARTMENTS.find((d) => d.name === dept);
  return found ? found.shortName : dept;
}
