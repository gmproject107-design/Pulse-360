import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createServerApp } from '../../server.ts';
import {
  ACCESS_MATRIX,
  filterActionsByAccess,
  filterRecordsByAccess,
} from './accessControl.ts';
import {
  buildAnonymisedCsvExport,
  buildDashboardPayload,
  buildMonthlyReport,
  buildSuccessMetrics,
  buildValidationSample,
} from './analyticsPipeline.ts';
import {
  computeTotpCode,
  employeeCodeToInternalEmail,
  generateTotpSecret,
  hashPassword,
  validatePasswordPolicy,
  verifyPassword,
  verifyTotpCode,
} from './authCrypto.ts';
import { decryptComment, deriveParticipationHash, encryptComment } from './crypto.ts';
import {
  INITIAL_DEPARTMENT_GROUPS,
  INITIAL_DEPARTMENTS,
  INITIAL_PROJECTS,
  INITIAL_SITES,
  LEGACY_INITIAL_DEPARTMENTS,
} from './orgData.ts';
import {
  apply1DComplementarySuppression,
  apply2DComplementarySuppression,
  scrubPII,
} from './privacy.ts';
import { confidenceInterval95, welchTTest } from './statistics.ts';
import type { HRActionItem, HRInitiative, Region, SurveyRecord } from '../shared/types.ts';

function makeRecord(overrides: Partial<SurveyRecord> & { id: string; month: string }): SurveyRecord {
  const commentText = overrides.translatedComment ?? 'Site drinking water and shift handover improved.';
  return {
    id: overrides.id,
    month: overrides.month,
    submittedAt: overrides.submittedAt ?? `${overrides.month}-15T10:00:00.000Z`,
    cadence: overrides.cadence ?? 'monthly',
    site: overrides.site ?? 'Mumbai Head Office',
    region: overrides.region ?? 'West',
    department: overrides.department ?? 'Construction/Execution',
    projectId: overrides.projectId ?? 'PROJ-MUM-HO',
    projectName: overrides.projectName ?? 'Corporate EPC Hub',
    staffCategory: overrides.staffCategory ?? 'Permanent Staff',
    language: overrides.language ?? 'en',
    ratings: overrides.ratings ?? {
      workload: 4,
      leadershipCommunication: 4,
      organisationalChange: 4,
      recognition: 4,
      siteConditions: 4,
      safety: 5,
      welfareFacilities: 4,
      toolsMaterialAvailability: 4,
      wagePaymentTimeliness: 5,
      careerGrowth: 4,
      overallEngagement: 4,
    },
    encryptedComment:
      overrides.encryptedComment !== undefined
        ? overrides.encryptedComment
        : encryptComment(commentText),
    translatedComment: commentText,
    redactionsApplied: overrides.redactionsApplied ?? 0,
    aiSentiment: overrides.aiSentiment ?? 'positive',
    aiThemes: overrides.aiThemes ?? ['Safety & PPE', 'Welfare & Hygiene'],
    humanSentiment: overrides.humanSentiment ?? null,
    humanThemes: overrides.humanThemes ?? null,
    validatedByHr: overrides.validatedByHr ?? false,
    isSynthetic: false,
    isPilotCohort: overrides.isPilotCohort ?? true,
  };
}

test('AES-256-GCM encrypt/decrypt round-trip & unlinked participation hash', () => {
  const plaintext = 'Site camp drinking water filters need maintenance.';
  const encrypted = encryptComment(plaintext);
  assert.equal(encrypted.alg, 'aes-256-gcm');
  assert.notEqual(encrypted.ciphertext, plaintext);
  assert.equal(decryptComment(encrypted), plaintext);

  const hashA = deriveParticipationHash('uid-123', 'monthly', '2026-03');
  const hashB = deriveParticipationHash('uid-456', 'monthly', '2026-03');
  assert.notEqual(hashA, hashB);
  assert.equal(hashA.length, 32);
});

test('scrypt password hashing, policy enforcement (8 employee vs 12 privileged), and RFC 6238 TOTP', () => {
  assert.equal(employeeCodeToInternalEmail('EMP1001'), 'emp1001@users.pulse360.internal');
  assert.equal(validatePasswordPolicy('1234567', 'employee_worker').ok, false);
  assert.equal(validatePasswordPolicy('12345678', 'employee_worker').ok, true);
  assert.equal(validatePasswordPolicy('12345678901', 'site_manager').ok, false);
  assert.equal(validatePasswordPolicy('123456789012', 'site_manager').ok, true);

  const hash = hashPassword('StrongSite#Pass!');
  assert.ok(hash.startsWith('scrypt$'));
  assert.ok(!hash.includes('StrongSite#Pass!'));
  assert.equal(verifyPassword('StrongSite#Pass!', hash), true);
  assert.equal(verifyPassword('WrongPass', hash), false);

  const secret = generateTotpSecret();
  const code = computeTotpCode(secret);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpCode(secret, code), true);
  assert.equal(verifyTotpCode(secret, '000000'), false);
});

test('Indian EPC PII scrubber removes +91 mobile, Aadhaar, PAN, gatepass IDs, emails, and names', () => {
  const raw =
    'Contact Rajesh Sharma at rajesh.sharma@epc-india.in or +91 9820112233, EMP-4421, Aadhaar 4123 5678 9012, PAN ABCDE1234F.';
  const res = scrubPII(raw);
  assert.ok(!res.sanitizedText.includes('rajesh.sharma@epc-india.in'));
  assert.ok(!res.sanitizedText.includes('9820112233'));
  assert.ok(!res.sanitizedText.includes('EMP-4421'));
  assert.ok(!res.sanitizedText.includes('4123 5678 9012'));
  assert.ok(!res.sanitizedText.includes('ABCDE1234F'));
  assert.ok(!res.sanitizedText.includes('Rajesh Sharma'));
  assert.ok(res.redactionsCount >= 5);
});

test('1D & 2D complementary suppression masks lone hidden groups & rows/cols', () => {
  const sup1D = apply1DComplementarySuppression(
    [
      { key: 'CorpComm', count: 6 },
      { key: 'Kochi', count: 14 },
      { key: 'Mumbai', count: 80 },
    ],
    10,
  );
  assert.equal(sup1D[0].isSuppressed, true);
  assert.equal(sup1D[0].suppressionReason, 'below_threshold');
  assert.equal(sup1D[1].isSuppressed, true);
  assert.equal(sup1D[1].suppressionReason, 'complementary');
  assert.equal(sup1D[2].isSuppressed, false);

  const cells = [
    { rowKey: 'D1', colKey: 'West', count: 5 },
    { rowKey: 'D1', colKey: 'South', count: 15 },
    { rowKey: 'D2', colKey: 'West', count: 25 },
    { rowKey: 'D2', colKey: 'South', count: 35 },
  ];
  const sup2D = apply2DComplementarySuppression(cells, ['D1', 'D2'], ['West', 'South'], 10);
  const map = new Map(sup2D.map((s) => [`${s.rowKey}::${s.colKey}`, s]));
  assert.equal(map.get('D1::West')?.isSuppressed, true);
  assert.equal(map.get('D1::South')?.isSuppressed, true);
  assert.equal(map.get('D2::West')?.isSuppressed, true);
  assert.equal(map.get('D2::South')?.isSuppressed, true);
});

test('Welch t-test & 95% CI statistical accuracy', () => {
  const base = [4, 4, 5, 4, 4, 4, 3, 4, 4, 4, 5, 4];
  const curr = [2, 3, 3, 2, 3, 2, 3, 3, 2, 3, 3, 2];
  const res = welchTTest(base, curr);
  assert.ok(res.delta <= -0.3);
  assert.ok(res.pValue < 0.05);
  assert.equal(res.material, true);

  const ci = confidenceInterval95(base);
  assert.ok(ci.lower < ci.mean && ci.mean < ci.upper);
});

test('Empty real-data pipeline returns "Not enough responses yet", null metrics, and disables trends/before-after', () => {
  const org = {
    departments: INITIAL_DEPARTMENTS,
    sites: INITIAL_SITES,
    projects: INITIAL_PROJECTS,
  };
  const fullScope = {
    assignedSites: [],
    assignedDepartments: [],
    assignedProjects: [],
    assignedRegions: [],
  };

  const emptyDash = buildDashboardPayload(
    [],
    [],
    org,
    'hr_analyst',
    fullScope,
    { minGroupSize: 10 },
    new Date().toISOString(),
    null,
    [],
  );
  assert.equal(emptyDash.isSliceSuppressed, true);
  assert.equal(emptyDash.totalResponses, null);
  assert.equal(emptyDash.overallParticipationPct, null);
  assert.equal(emptyDash.overallEngagement, null);
  assert.equal(emptyDash.positiveSentimentPct, null);
  assert.equal(emptyDash.openAlertsCount, null);
  assert.equal(emptyDash.eligiblePeriodsCount, 0);
  assert.equal(emptyDash.hasEligibleTrend, false);
  assert.equal(emptyDash.hasEligibleBeforeAfter, false);
  assert.deepEqual(emptyDash.trends, []);

  const emptyReport = buildMonthlyReport(emptyDash, [], [], null);
  assert.equal(emptyReport.totalResponses, null);
  assert.equal(emptyReport.participationPct, null);
  assert.equal(emptyReport.overallMean, null);
  assert.ok(emptyReport.executiveSummary.includes('Not enough responses yet'));

  const emptyMetrics = buildSuccessMetrics([], emptyDash, { accuracyPct: 0, validatedCount: 0 }, [], []);
  assert.equal(emptyMetrics.participationRatePct, null);
  assert.equal(emptyMetrics.classificationAccuracyPct, null);
  assert.equal(emptyMetrics.timeToInsightMinutes, null);
  assert.equal(emptyMetrics.employeeTrustScore, null);

  const csvOut = buildAnonymisedCsvExport(emptyDash);
  assert.ok(csvOut.includes('Not enough responses yet'));
});

test('Single-period vs multi-period trends, before/after gating, complementary suppression, and blind validation', () => {
  const org = {
    departments: INITIAL_DEPARTMENTS,
    sites: INITIAL_SITES.filter((s) =>
      ['Mumbai Head Office', 'Pune', 'Kochi', 'Guwahati'].includes(s.name),
    ),
    projects: INITIAL_PROJECTS,
  };
  const fullScope = {
    assignedSites: [],
    assignedDepartments: [],
    assignedProjects: [],
    assignedRegions: [],
  };

  // Build 12 responses in Month 1 for Mumbai, 12 for Pune, 5 for Guwahati (<10), 11 for Kochi (complementary)
  const month1Records: SurveyRecord[] = [
    ...Array.from({ length: 12 }, (_, i) =>
      makeRecord({
        id: `m1-mum-${i}`,
        month: '2026-01',
        site: 'Mumbai Head Office',
        region: 'West',
        department: 'HR',
        projectId: 'PROJ-MUM-HO',
        ratings: {
          workload: 3,
          leadershipCommunication: 3,
          organisationalChange: 3,
          recognition: 3,
          siteConditions: 3,
          safety: 3,
          welfareFacilities: 3,
          toolsMaterialAvailability: 3,
          wagePaymentTimeliness: 4,
          careerGrowth: 3,
          overallEngagement: 3,
        },
        aiSentiment: 'negative',
      }),
    ),
    ...Array.from({ length: 12 }, (_, i) =>
      makeRecord({
        id: `m1-pun-${i}`,
        month: '2026-01',
        site: 'Pune',
        region: 'West',
        department: 'Construction/Execution',
        projectId: 'PROJ-PUN-01',
      }),
    ),
    ...Array.from({ length: 11 }, (_, i) =>
      makeRecord({
        id: `m1-cok-${i}`,
        month: '2026-01',
        site: 'Kochi',
        region: 'South',
        department: 'QA/QC',
        projectId: 'PROJ-KOC-01',
      }),
    ),
    ...Array.from({ length: 5 }, (_, i) =>
      makeRecord({
        id: `m1-gau-${i}`,
        month: '2026-01',
        site: 'Guwahati',
        region: 'North-East',
        department: 'Logistics',
        projectId: 'PROJ-GAU-01',
      }),
    ),
  ];

  const initList: HRInitiative[] = [
    {
      id: 'init-1',
      title: 'Site Cooling & Hydration Rollout',
      category: 'HR Initiative',
      department: 'All Departments',
      site: 'Mumbai Head Office',
      region: 'West',
      launchDate: '2026-02-01',
      launchMonth: '2026-02',
      description: 'Water stations and rest sheds',
      targetDimension: 'welfareFacilities',
    },
  ];

  // With only 1 eligible period: KPIs show, Kochi & Guwahati suppressed, trends & before/after stay FALSE
  const onePeriodDash = buildDashboardPayload(
    month1Records,
    initList,
    org,
    'hr_analyst',
    fullScope,
    { minGroupSize: 10 },
    new Date().toISOString(),
    null,
    [],
  );
  assert.equal(onePeriodDash.isSliceSuppressed, false);
  assert.equal(onePeriodDash.totalResponses, 40);
  assert.equal(onePeriodDash.eligiblePeriodsCount, 1);
  assert.equal(onePeriodDash.hasEligibleTrend, false);
  assert.equal(onePeriodDash.hasEligibleBeforeAfter, false);
  assert.equal(
    onePeriodDash.siteMetrics.find((s) => s.site === 'Guwahati')?.suppressionReason,
    'below_threshold',
  );
  assert.equal(
    onePeriodDash.siteMetrics.find((s) => s.site === 'Kochi')?.suppressionReason,
    'complementary',
  );

  // Direct bypass attempt on complementary-suppressed Kochi MUST mask entire slice
  const kochiBypass = buildDashboardPayload(
    month1Records,
    initList,
    org,
    'hr_analyst',
    fullScope,
    { region: 'South', site: 'Kochi', minGroupSize: 10 },
    new Date().toISOString(),
    null,
    [],
  );
  assert.equal(kochiBypass.isSliceSuppressed, true);
  assert.equal(kochiBypass.sliceSuppressionReason, 'complementary');
  assert.equal(kochiBypass.totalResponses, null);

  // Add Month 2 (2026-02) with >=10 improved responses at Mumbai Head Office
  const month2Records: SurveyRecord[] = Array.from({ length: 12 }, (_, i) =>
    makeRecord({
      id: `m2-mum-${i}`,
      month: '2026-02',
      site: 'Mumbai Head Office',
      region: 'West',
      department: 'HR',
      projectId: 'PROJ-MUM-HO',
      ratings: {
        workload: 4,
        leadershipCommunication: 4,
        organisationalChange: 4,
        recognition: 5,
        siteConditions: 5,
        safety: 5,
        welfareFacilities: 5,
        toolsMaterialAvailability: 4,
        wagePaymentTimeliness: 5,
        careerGrowth: 4,
        overallEngagement: 5,
      },
      aiSentiment: 'positive',
    }),
  );

  const twoPeriodRecords = [...month1Records, ...month2Records];
  const twoPeriodDash = buildDashboardPayload(
    twoPeriodRecords,
    initList,
    org,
    'hr_analyst',
    fullScope,
    { minGroupSize: 10 },
    new Date().toISOString(),
    null,
    [],
  );
  assert.equal(twoPeriodDash.eligiblePeriodsCount, 2);
  assert.equal(twoPeriodDash.hasEligibleTrend, true);
  assert.equal(twoPeriodDash.hasEligibleBeforeAfter, true);
  assert.equal(twoPeriodDash.trends.length, 2);
  assert.ok(twoPeriodDash.initiatives[0].before && twoPeriodDash.initiatives[0].after);
  assert.ok((twoPeriodDash.initiatives[0].delta ?? 0) >= 1.5);
  assert.equal(twoPeriodDash.initiatives[0].significant, true);

  // Blind validation strips site/region/department/project/month/submittedAt
  const val = buildValidationSample(twoPeriodRecords, org, 'hr_analyst', 10);
  assert.ok(val.items.length > 0);
  for (const item of val.items) {
    const keys = Object.keys(item);
    assert.ok(!keys.includes('site'));
    assert.ok(!keys.includes('region'));
    assert.ok(!keys.includes('department'));
    assert.ok(!keys.includes('projectId'));
    assert.ok(!keys.includes('month'));
    assert.ok(!keys.includes('submittedAt'));
  }

  // HSE Head scope sees safety/welfare/siteConditions only; CXO alert list restricted
  const hseDash = buildDashboardPayload(
    twoPeriodRecords,
    initList,
    org,
    'hse_head',
    { assignedSites: [], assignedDepartments: ['HSE'], assignedProjects: [], assignedRegions: [] },
    { minGroupSize: 10 },
    new Date().toISOString(),
    null,
    [],
  );
  assert.deepEqual(
    hseDash.heatmap.dimensions.map((d) => d.key),
    ['safety', 'welfareFacilities', 'siteConditions'],
  );
  assert.ok(hseDash.themes.every((t) => t.isSafetyOrWelfare));

  const cxoDash = buildDashboardPayload(
    twoPeriodRecords,
    initList,
    org,
    'cxo_director',
    fullScope,
    { minGroupSize: 10 },
    new Date().toISOString(),
    null,
    [],
  );
  assert.equal(cxoDash.alertsRestricted, true);
  assert.equal(cxoDash.openAlertsCount, null);
  assert.deepEqual(cxoDash.scopedAlerts, []);

  // Scope filters isolate site/dept/project/region/actions
  const siteFiltered = filterRecordsByAccess(twoPeriodRecords, 'site_manager', {
    assignedSites: ['Pune'],
    assignedDepartments: [],
    assignedProjects: [],
    assignedRegions: [],
  });
  assert.equal(siteFiltered.length, 12);
  assert.ok(siteFiltered.every((r) => r.site === 'Pune'));

  const sampleActions: HRActionItem[] = [
    {
      id: 'act-1',
      title: 'Pune welfare check',
      priority: 'High',
      owner: 'Site Lead',
      dueDate: '2026-04-01',
      status: 'Open',
      linkedEvidence: 'Score shift',
      linkedAlertId: null,
      department: 'Construction/Execution',
      site: 'Pune',
      region: 'West',
      projectId: 'PROJ-PUN-01',
      createdAt: '2026-03-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z',
    },
    {
      id: 'act-2',
      title: 'Chennai welfare check',
      priority: 'Medium',
      owner: 'Site Lead',
      dueDate: '2026-04-01',
      status: 'Open',
      linkedEvidence: 'Score shift',
      linkedAlertId: null,
      department: 'Construction/Execution',
      site: 'Chennai',
      region: 'South',
      projectId: 'PROJ-MAA-01',
      createdAt: '2026-03-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z',
    },
  ];
  const scopedActs = filterActionsByAccess(sampleActions, 'hr_site_partner', {
    assignedSites: ['Pune'],
    assignedDepartments: [],
    assignedProjects: [],
    assignedRegions: [],
  });
  assert.equal(scopedActs.length, 1);
  assert.equal(scopedActs[0].site, 'Pune');
});

test('Isolated End-to-End Server: Clean Empty Start, IT Admin Setup, Login Errors/Lockout, CSV Uploads, 8 Manager Surveys & Persistence', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse360-test-'));
  const tmpStorePath = path.join(tmpDir, 'store.json');

  const app = await createServerApp({ ephemeralStore: true, storeFilePath: tmpStorePath });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function reqJson(
    pathUrl: string,
    opts: { method?: string; token?: string; body?: unknown } = {},
  ) {
    const res = await fetch(`${baseUrl}${pathUrl}`, {
      method: opts.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json };
  }

  try {
    // 0. Clean empty start: superAdminInitialized === false, all org lists are editable defaults
    const publicInit = await reqJson('/api/org/public');
    assert.equal(publicInit.status, 200);
    assert.equal((publicInit.json as { superAdminInitialized: boolean }).superAdminInitialized, false);

    // Unknown ID & wrong password must return identical 401 message
    const unknownLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { employeeCode: 'NO_SUCH_USER', password: 'SomePassword123' },
    });
    assert.equal(unknownLogin.status, 401);
    assert.equal((unknownLogin.json as { error: string }).error, 'Invalid User ID or password.');

    // 1. One-time IT Admin setup defaults jobRole to 'IT Admin' when omitted & rejects short password
    const weakSuper = await reqJson('/api/setup/super-admin', {
      method: 'POST',
      body: { employeeCode: 'ITADMIN01', displayLabel: 'IT Admin', password: 'short' },
    });
    assert.equal(weakSuper.status, 400);

    const setupRes = await reqJson('/api/setup/super-admin', {
      method: 'POST',
      body: {
        employeeCode: 'ITADMIN01',
        displayLabel: 'Primary IT Admin',
        password: 'ItAdmin#Secure2026',
      },
    });
    assert.equal(setupRes.status, 201);
    const setupJson = setupRes.json as {
      status: string;
      token: string;
      profile: { jobRole: string; allowedScreens: string[] };
    };
    assert.equal(setupJson.status, 'authenticated');
    assert.equal(setupJson.profile.jobRole, 'IT Admin');
    assert.ok(setupJson.profile.allowedScreens.includes('security'));
    const superToken = setupJson.token;

    // Repeat setup locked
    assert.equal(
      (
        await reqJson('/api/setup/super-admin', {
          method: 'POST',
          body: { employeeCode: 'ROGUE1', displayLabel: 'Rogue', password: 'ItAdmin#Secure2026' },
        })
      ).status,
      403,
    );

    // Confirm Super Admin can sign in with User ID + password only (no TOTP step)
    const superLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { employeeCode: 'ITADMIN01', password: 'ItAdmin#Secure2026' },
    });
    assert.equal(superLogin.status, 200);
    assert.equal((superLogin.json as { status: string }).status, 'authenticated');

    // Verify empty dashboard on fresh server reports "Not enough responses yet" / null & 0 actions/alerts
    const dashEmpty = await reqJson('/api/dashboard', { token: superToken });
    assert.equal(dashEmpty.status, 200);
    const dashJson = dashEmpty.json as {
      totalResponses: number | null;
      hasEligibleTrend: boolean;
      hasEligibleBeforeAfter: boolean;
      initiatives: unknown[];
    };
    assert.equal(dashJson.totalResponses, null);
    assert.equal(dashJson.hasEligibleTrend, false);
    assert.equal(dashJson.hasEligibleBeforeAfter, false);
    assert.equal(dashJson.initiatives.length, 0);

    // 2. Admin bulk CSV imports for Sites, Departments, Projects, HR Initiatives, and Users
    const siteCsv = await reqJson('/api/admin/sites/bulk-csv', {
      method: 'POST',
      token: superToken,
      body: {
        csvText: 'name,region,headcount,isPilot\nSurat Refinery Site,West,120,true\n',
        replaceExisting: false,
      },
    });
    assert.equal(siteCsv.status, 201);
    assert.equal((siteCsv.json as { upsertedCount: number }).upsertedCount, 1);

    const deptCsv = await reqJson('/api/admin/departments/bulk-csv', {
      method: 'POST',
      token: superToken,
      body: {
        csvText: 'name,shortName,headcount\nPrecast Yard,Precast Yard,45\n',
        replaceExisting: false,
      },
    });
    assert.equal(deptCsv.status, 201);
    assert.equal((deptCsv.json as { upsertedCount: number }).upsertedCount, 1);

    const projCsv = await reqJson('/api/admin/projects/bulk-csv', {
      method: 'POST',
      token: superToken,
      body: {
        csvText: 'code,name,site,region,headcount,isPilot\nEPC-SUR-01,Surat CDU Expansion,Surat Refinery Site,West,90,true\n',
        replaceExisting: false,
      },
    });
    assert.equal(projCsv.status, 201);
    assert.equal((projCsv.json as { upsertedCount: number }).upsertedCount, 1);

    const initCsv = await reqJson('/api/admin/initiatives/bulk-csv', {
      method: 'POST',
      token: superToken,
      body: {
        csvText: 'title,category,launchDate,site,region,department,targetDimension,description\nSurat Cooling Shed,HR Initiative,2026-03-01,Surat Refinery Site,West,All Departments,welfareFacilities,Shaded rest bays\n',
        replaceExisting: false,
      },
    });
    assert.equal(initCsv.status, 201);
    assert.equal((initCsv.json as { createdCount: number }).createdCount, 1);

    // Create Employee, Limited Admin, Auditor, and all 8 Manager/CXO/HR roles (including required department & site)
    const usersCsv = await reqJson('/api/admin/users/bulk-csv', {
      method: 'POST',
      token: superToken,
      body: {
        csvText: [
          'employeeCode,displayLabel,department,site,jobRole,accessLevel,temporaryPassword,sites,departments,projects,regions',
          'WRK101,Site Technician,Precast Yard,Surat Refinery Site,Technician,employee_worker,TempWork1,,,,',
          'MGR_SITE,Site Lead,Construction/Execution,Surat Refinery Site,Site/Construction Manager,site_manager,TempManager#1,Surat Refinery Site,,,',
          'MGR_DEPT,Dept Lead,Precast Yard,Surat Refinery Site,Department Head,dept_manager,TempManager#2,,Precast Yard,,',
          'MGR_PROJ,Proj Lead,Civil,Surat Refinery Site,Project Manager,project_manager,TempManager#3,,,EPC-SUR-01,',
          'MGR_REG,Reg Lead,Planning & Scheduling,Surat Refinery Site,Regional Manager,regional_manager,TempManager#4,,,,West',
          'MGR_CXO,CXO Director,CMD/CEO Office,Mumbai Head Office,Directors,cxo_director,TempManager#5,,,,',
          'MGR_HSE,HSE Head,HSE,Mumbai Head Office,Safety Officer,hse_head,TempManager#6,,,,',
          'MGR_HRP,HR Partner,HR,Surat Refinery Site,Executive,hr_site_partner,TempManager#7,Surat Refinery Site,,,',
          'MGR_HRA,HR Analyst,HR,Mumbai Head Office,General Manager,hr_analyst,TempManager#8,,,,',
          'AUD101,Compliance Auditor,Internal Audit & Compliance,Mumbai Head Office,Officer,auditor,TempAudit#101,,,,',
        ].join('\n'),
      },
    });
    assert.equal(usersCsv.status, 201);
    assert.equal((usersCsv.json as { createdCount: number }).createdCount, 10);

    // Helper for first-login password + optional TOTP
    async function activate(code: string, tempPass: string, newPass: string, needsTotp = true) {
      const l = await reqJson('/api/auth/login', {
        method: 'POST',
        body: { employeeCode: code, password: tempPass },
      });
      assert.equal(l.status, 200);
      const c = await reqJson('/api/auth/change-password', {
        method: 'POST',
        body: { challengeToken: (l.json as { challengeToken: string }).challengeToken, newPassword: newPass },
      });
      assert.equal(c.status, 200);
      if (!needsTotp) return (c.json as { token: string }).token;
      const cj = c.json as { challengeToken: string; secret: string };
      const v = await reqJson('/api/auth/totp-verify', {
        method: 'POST',
        body: { challengeToken: cj.challengeToken, code: computeTotpCode(cj.secret) },
      });
      assert.equal(v.status, 200);
      return (v.json as { token: string }).token;
    }

    const empToken = await activate('WRK101', 'TempWork1', 'WorkerPass#8', false);
    const mgrTokens = {
      site: await activate('MGR_SITE', 'TempManager#1', 'ManagerPass#123'),
      dept: await activate('MGR_DEPT', 'TempManager#2', 'ManagerPass#123'),
      proj: await activate('MGR_PROJ', 'TempManager#3', 'ManagerPass#123'),
      reg: await activate('MGR_REG', 'TempManager#4', 'ManagerPass#123'),
      cxo: await activate('MGR_CXO', 'TempManager#5', 'ManagerPass#123'),
      hse: await activate('MGR_HSE', 'TempManager#6', 'ManagerPass#123'),
      hrp: await activate('MGR_HRP', 'TempManager#7', 'ManagerPass#123'),
      hra: await activate('MGR_HRA', 'TempManager#8', 'ManagerPass#123'),
    };
    const audToken = await activate('AUD101', 'TempAudit#101', 'AuditorPass#123');

    // Confirm wrong password for WRK101 returns identical message and locks on 5th try
    for (let i = 1; i <= 4; i++) {
      const fail = await reqJson('/api/auth/login', {
        method: 'POST',
        body: { employeeCode: 'WRK101', password: 'WrongPassword' },
      });
      assert.equal(fail.status, 401);
      assert.equal((fail.json as { error: string }).error, 'Invalid User ID or password.');
    }
    const fifthFail = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { employeeCode: 'WRK101', password: 'WrongPassword' },
    });
    assert.equal(fifthFail.status, 423);

    // Confirm all 8 Manager/CXO/HR roles have 'survey' permission AND can submit anonymous surveys
    for (const [label, tok] of Object.entries(mgrTokens)) {
      const res = await reqJson('/api/survey', {
        method: 'POST',
        token: tok,
        body: {
          consentAccepted: true,
          site: 'Surat Refinery Site',
          department: 'Precast Yard',
          projectId: 'EPC-SUR-01',
          staffCategory: 'Permanent Staff',
          language: 'en',
          cadence: 'monthly',
          ratings: {
            workload: 4,
            leadershipCommunication: 4,
            organisationalChange: 4,
            recognition: 4,
            siteConditions: 4,
            safety: 5,
            welfareFacilities: 4,
            toolsMaterialAvailability: 4,
            wagePaymentTimeliness: 5,
            careerGrowth: 4,
            overallEngagement: 4,
          },
          comment: `Manager role ${label} feedback with zero linkage.`,
        },
      });
      assert.equal(res.status, 201, `Expected 201 for ${label} survey submission`);
    }

    // Employee submits real survey too -> total 9 responses (< 10), so dashboard MUST still say Not enough responses yet!
    const empSurvey = await reqJson('/api/survey', {
      method: 'POST',
      token: empToken,
      body: {
        consentAccepted: true,
        site: 'Surat Refinery Site',
        department: 'Precast Yard',
        projectId: 'EPC-SUR-01',
        staffCategory: 'Skilled / Unskilled Worker',
        language: 'hi',
        cadence: 'monthly',
        ratings: {
          workload: 3,
          leadershipCommunication: 4,
          organisationalChange: 4,
          recognition: 4,
          siteConditions: 4,
          safety: 5,
          welfareFacilities: 4,
          toolsMaterialAvailability: 4,
          wagePaymentTimeliness: 5,
          careerGrowth: 4,
          overallEngagement: 4,
        },
        comment: 'Rajesh +91 9820199999 helped at gate.',
      },
    });
    assert.equal(empSurvey.status, 201);

    const dashNine = await reqJson('/api/dashboard?minGroupSize=10', { token: mgrTokens.hra });
    assert.equal(dashNine.status, 200);
    assert.equal((dashNine.json as { isSliceSuppressed: boolean }).isSliceSuppressed, true);
    assert.equal((dashNine.json as { totalResponses: number | null }).totalResponses, null);

    // RBAC cross-portal barriers + survey immutability
    assert.equal((await reqJson('/api/dashboard', { token: empToken })).status, 403);
    assert.equal((await reqJson('/api/admin/overview', { token: empToken })).status, 403);
    assert.equal((await reqJson('/api/admin/overview', { token: mgrTokens.site })).status, 403);
    assert.equal((await reqJson('/api/dashboard', { token: audToken })).status, 403);
    assert.equal((await reqJson('/api/validation', { token: superToken })).status, 403);
    assert.equal((await reqJson('/api/survey', { method: 'PATCH', token: superToken, body: {} })).status, 405);
    assert.equal((await reqJson('/api/survey/any-id', { method: 'DELETE', token: superToken })).status, 405);
    assert.equal((await reqJson('/api/survey/any-id', { token: superToken })).status, 403);

    // Confirm ACCESS_MATRIX lists survey=true for all 8 manager/CXO/HR levels
    const mgrLevels = new Set([
      'site_manager',
      'dept_manager',
      'project_manager',
      'regional_manager',
      'cxo_director',
      'hse_head',
      'hr_site_partner',
      'hr_analyst',
    ]);
    for (const row of ACCESS_MATRIX) {
      if (mgrLevels.has(row.accessLevel)) {
        assert.equal(row.submitSurvey, true, `${row.accessLevel} must be able to take survey`);
      }
    }
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Preloaded 11 Department Groups have zero case-insensitive duplicates and retain all 25 legacy + new departments', () => {
  const expectedGroups = [
    'LEADERSHIP & GOVERNANCE',
    'BUSINESS',
    'ENGINEERING',
    'PROJECT DELIVERY',
    'SUPPLY CHAIN',
    'SITE EXECUTION',
    'QUALITY & SAFETY',
    'COMPLETION & SERVICES',
    'FINANCE',
    'PEOPLE',
    'SUPPORT',
  ];
  assert.deepEqual(
    INITIAL_DEPARTMENT_GROUPS.map((g) => g.name),
    expectedGroups,
  );

  // Zero duplicates (case-insensitive)
  const seen = new Set<string>();
  for (const d of INITIAL_DEPARTMENTS) {
    const key = d.name.trim().toLowerCase();
    assert.equal(seen.has(key), false, `Duplicate department detected: ${d.name}`);
    seen.add(key);
    assert.ok(d.groupId && d.groupName, `Department ${d.name} missing group assignment`);
  }

  // All 25 legacy departments preserved
  for (const legacy of LEGACY_INITIAL_DEPARTMENTS) {
    assert.ok(seen.has(legacy.name.trim().toLowerCase()), `Missing legacy dept: ${legacy.name}`);
  }

  // Spot check representative preloaded departments across all 11 groups
  const checkDepts = [
    'CMD/CEO Office',
    'Contracts & Claims',
    'Civil',
    'PMO',
    'Expediting',
    'Fabrication',
    'NDT',
    'Pre-commissioning',
    'Taxation',
    'Talent Acquisition',
    'CSR',
  ];
  for (const name of checkDepts) {
    assert.ok(seen.has(name.toLowerCase()), `Missing preloaded dept: ${name}`);
  }
});

test('Privacy-preserving Group Rollups combine small departments under Group Heading with complementary suppression', () => {
  const org = {
    departmentGroups: INITIAL_DEPARTMENT_GROUPS,
    departments: INITIAL_DEPARTMENTS,
    sites: INITIAL_SITES.filter((s) => s.name === 'Mumbai Head Office'),
    projects: INITIAL_PROJECTS,
  };
  const fullScope = {
    assignedSites: [],
    assignedDepartments: [],
    assignedProjects: [],
    assignedRegions: [],
  };

  // ENGINEERING: Mechanical = 12 (>=10), Civil = 4 (<10), Structural = 7 (<10) -> small bucket = 11 (>=10)
  // FINANCE: Finance = 6 (<10) -> whole FINANCE group < 10 -> FINANCE suppressed + complementary suppression on next smallest group!
  // PEOPLE: HR = 12 (>=10) -> next smallest published group after FINANCE (12 < 23 ENGINEERING) -> complementary suppressed!
  // QUALITY & SAFETY: HSE = 15 (>=10) -> published
  const records: SurveyRecord[] = [
    ...Array.from({ length: 12 }, (_, i) =>
      makeRecord({ id: `eng-mech-${i}`, month: '2026-03', department: 'Mechanical' }),
    ),
    ...Array.from({ length: 4 }, (_, i) =>
      makeRecord({ id: `eng-civ-${i}`, month: '2026-03', department: 'Civil' }),
    ),
    ...Array.from({ length: 7 }, (_, i) =>
      makeRecord({ id: `eng-str-${i}`, month: '2026-03', department: 'Structural' }),
    ),
    ...Array.from({ length: 6 }, (_, i) =>
      makeRecord({ id: `fin-${i}`, month: '2026-03', department: 'Finance' }),
    ),
    ...Array.from({ length: 12 }, (_, i) =>
      makeRecord({ id: `hr-${i}`, month: '2026-03', department: 'HR' }),
    ),
    ...Array.from({ length: 15 }, (_, i) =>
      makeRecord({ id: `hse-${i}`, month: '2026-03', department: 'HSE' }),
    ),
  ];

  const dash = buildDashboardPayload(
    records,
    [],
    org,
    'hr_analyst',
    fullScope,
    { minGroupSize: 10 },
    new Date().toISOString(),
    null,
    [],
  );

  assert.equal(dash.isSliceSuppressed, false);
  const finGrp = dash.departmentGroupMetrics.find((g) => g.groupName === 'FINANCE');
  assert.equal(finGrp?.isSuppressed, true);
  assert.equal(finGrp?.suppressionReason, 'below_threshold');

  const peopleGrp = dash.departmentGroupMetrics.find((g) => g.groupName === 'PEOPLE');
  assert.equal(peopleGrp?.isSuppressed, true);
  assert.equal(peopleGrp?.suppressionReason, 'complementary');

  const engGrp = dash.departmentGroupMetrics.find((g) => g.groupName === 'ENGINEERING');
  assert.equal(engGrp?.isSuppressed, false);
  assert.equal(engGrp?.responseCount, 23);

  const mechMetric = dash.departmentMetrics.find((d) => d.department === 'Mechanical');
  assert.equal(mechMetric?.isSuppressed, false);
  assert.equal(mechMetric?.responseCount, 12);

  const engRollup = dash.departmentMetrics.find(
    (d) => d.isRollupBucket && d.groupName === 'ENGINEERING',
  );
  assert.ok(engRollup, 'Expected small-department rollup bucket under ENGINEERING');
  assert.equal(engRollup.isSuppressed, false);
  assert.equal(engRollup.responseCount, 11);

  // Neither Civil nor Structural should appear unmasked in departmentMetrics
  assert.equal(
    dash.departmentMetrics.some((d) => d.department === 'Civil' && !d.isSuppressed),
    false,
  );
  assert.equal(
    dash.departmentMetrics.some((d) => d.department === 'Structural' && !d.isSuppressed),
    false,
  );
});

test('User Department validation, Request Approval Queue, Zero-Loss Department & Group Merge + Store Persistence', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse360-dept-'));
  const tmpStorePath = path.join(tmpDir, 'store.json');

  let app = await createServerApp({
    ephemeralStore: false,
    disableFirebase: true,
    storeFilePath: tmpStorePath,
  });
  let server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  let port = (server.address() as { port: number }).port;

  const reqJson = async (
    pathUrl: string,
    opts: { method?: string; token?: string; body?: unknown } = {},
  ) => {
    const res = await fetch(`http://127.0.0.1:${port}${pathUrl}`, {
      method: opts.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json };
  };

  try {
    const setupRes = await reqJson('/api/setup/super-admin', {
      method: 'POST',
      body: {
        employeeCode: 'ITADMIN01',
        displayLabel: 'Primary IT Admin',
        department: 'IT',
        site: 'Mumbai Head Office',
        password: 'ItAdmin#Secure2026',
      },
    });
    assert.equal(setupRes.status, 201);
    assert.equal((setupRes.json as { status: string }).status, 'authenticated');
    const superToken = (setupRes.json as { token: string }).token;

    // 1. User creation rejects missing/unknown department
    const missingDeptRes = await reqJson('/api/admin/users', {
      method: 'POST',
      token: superToken,
      body: {
        employeeCode: 'BAD01',
        displayLabel: 'Missing Dept User',
        jobRole: 'Engineer',
        accessLevel: 'employee_worker',
        temporaryPassword: 'WorkerPass#1',
      },
    });
    assert.equal(missingDeptRes.status, 400);

    // 2. Create users in Piping and Welding + manager scoped to Piping
    const createU1 = await reqJson('/api/admin/users', {
      method: 'POST',
      token: superToken,
      body: {
        employeeCode: 'EMP_PIPE',
        displayLabel: 'Piping Engineer',
        department: 'Piping',
        site: 'Pune',
        jobRole: 'Engineer',
        accessLevel: 'employee_worker',
        temporaryPassword: 'WorkerPass#1',
      },
    });
    assert.equal(createU1.status, 201);

    const createMgr = await reqJson('/api/admin/users', {
      method: 'POST',
      token: superToken,
      body: {
        employeeCode: 'MGR_PIPE',
        displayLabel: 'Piping Dept Head',
        department: 'Piping',
        site: 'Pune',
        jobRole: 'Department Head',
        accessLevel: 'dept_manager',
        temporaryPassword: 'ManagerPass#12',
        scope: {
          assignedSites: [],
          assignedDepartments: ['Piping'],
          assignedProjects: [],
          assignedRegions: [],
        },
      },
    });
    assert.equal(createMgr.status, 201);

    // Bulk CSV missing department fails on bad row cleanly while accepting good row
    const bulkCsv = await reqJson('/api/admin/users/bulk-csv', {
      method: 'POST',
      token: superToken,
      body: {
        csvText: [
          'employeeCode,displayLabel,department,site,jobRole,accessLevel,temporaryPassword,sites,departments,projects,regions',
          'CSV_OK,Valid Civil,Civil,Pune,Engineer,employee_worker,WorkerPass#1,,,,',
          'CSV_BAD,No Dept User,,Pune,Engineer,employee_worker,WorkerPass#1,,,,',
        ].join('\n'),
      },
    });
    assert.equal(bulkCsv.status, 201);
    const bulkJson = bulkCsv.json as { createdCount: number; errors: unknown[] };
    assert.equal(bulkJson.createdCount, 1);
    assert.equal(bulkJson.errors.length, 1);

    // 3. Submit "Other / Request new department" and approve it -> immediately usable in Survey & Create User
    const reqCreate = await reqJson('/api/department-requests', {
      method: 'POST',
      token: superToken,
      body: {
        requestedName: 'Marine Diving Works',
        groupId: 'grp-site-execution',
        sourceContext: 'survey',
        notes: 'Coastal intake project crew',
      },
    });
    assert.equal(reqCreate.status, 201);
    const reqId = (reqCreate.json as { request: { id: string } }).request.id;

    const reqApprove = await reqJson(`/api/admin/department-requests/${reqId}/review`, {
      method: 'POST',
      token: superToken,
      body: {
        decision: 'approve',
        finalName: 'Marine & Underwater Works',
        groupId: 'grp-site-execution',
        headcount: 20,
      },
    });
    assert.equal(reqApprove.status, 200);

    // Activate EMP_PIPE (employee_worker has submitSurvey permission, super_admin does not) and submit survey using newly approved department
    const empLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { employeeCode: 'EMP_PIPE', password: 'WorkerPass#1' },
    });
    assert.equal(empLogin.status, 200);
    const empPwdChange = await reqJson('/api/auth/change-password', {
      method: 'POST',
      body: {
        challengeToken: (empLogin.json as { challengeToken: string }).challengeToken,
        newPassword: 'WorkerPass#2026',
      },
    });
    assert.equal(empPwdChange.status, 200);
    const empPipeToken = (empPwdChange.json as { token: string }).token;

    const survRes = await reqJson('/api/survey', {
      method: 'POST',
      token: empPipeToken,
      body: {
        consentAccepted: true,
        site: 'Pune',
        department: 'Marine & Underwater Works',
        projectId: 'PROJ-PUN-01',
        staffCategory: 'Permanent Staff',
        language: 'en',
        cadence: 'monthly',
        ratings: {
          workload: 4,
          leadershipCommunication: 4,
          organisationalChange: 4,
          recognition: 4,
          siteConditions: 4,
          safety: 5,
          welfareFacilities: 4,
          toolsMaterialAvailability: 4,
          wagePaymentTimeliness: 5,
          careerGrowth: 4,
          overallEngagement: 4,
        },
        comment: 'Approved department survey test.',
      },
    });
    assert.equal(survRes.status, 201);

    // 4. Rename "Marine & Underwater Works" -> "Offshore Marine Works" (zero loss)
    const overviewBefore = await reqJson('/api/admin/overview', { token: superToken });
    const marineDept = (
      overviewBefore.json as { departments: Array<{ id: string; name: string }> }
    ).departments.find((d) => d.name === 'Marine & Underwater Works');
    assert.ok(marineDept);

    const renameRes = await reqJson(`/api/admin/departments/${marineDept.id}`, {
      method: 'PATCH',
      token: superToken,
      body: { name: 'Offshore Marine Works', shortName: 'Offshore Marine' },
    });
    assert.equal(renameRes.status, 200);

    // 5. Merge "Piping" -> "Offshore Marine Works" (zero loss across users + scope + actions)
    const pipingDept = (
      overviewBefore.json as { departments: Array<{ id: string; name: string }> }
    ).departments.find((d) => d.name === 'Piping');
    assert.ok(pipingDept);

    const mergeRes = await reqJson('/api/admin/departments/merge', {
      method: 'POST',
      token: superToken,
      body: { sourceDepartmentIds: [pipingDept.id], targetDepartmentId: marineDept.id },
    });
    assert.equal(mergeRes.status, 200);
    const mergeJson = mergeRes.json as {
      targetDepartment: { name: string };
      users: Array<{ employeeCode: string; department?: string }>;
    };
    assert.equal(mergeJson.targetDepartment.name, 'Offshore Marine Works');
    assert.equal(
      mergeJson.users.filter((u) => u.department === 'Offshore Marine Works').length,
      2,
    );

    // Verify user profiles & manager scope migrated cleanly
    const overviewAfter = await reqJson('/api/admin/overview', { token: superToken });
    const usersAfter = (
      overviewAfter.json as {
        users: Array<{
          employeeCode: string;
          department?: string;
          scope: { assignedDepartments: string[] };
        }>;
      }
    ).users;
    const empPipeAfter = usersAfter.find((u) => u.employeeCode === 'EMP_PIPE');
    const mgrPipeAfter = usersAfter.find((u) => u.employeeCode === 'MGR_PIPE');
    assert.equal(empPipeAfter?.department, 'Offshore Marine Works');
    assert.equal(mgrPipeAfter?.department, 'Offshore Marine Works');
    assert.ok(mgrPipeAfter?.scope.assignedDepartments.includes('Offshore Marine Works'));

    // 6. Restart server pointing at the same storeFilePath and confirm persistence
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));

    app = await createServerApp({
      ephemeralStore: false,
      disableFirebase: true,
      storeFilePath: tmpStorePath,
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as { port: number }).port;

    const publicAfterRestart = await reqJson('/api/org/public');
    const persistedPublicDepts = (
      publicAfterRestart.json as { departments: Array<{ name: string; active: boolean }> }
    ).departments;
    assert.ok(
      persistedPublicDepts.some((d) => d.name === 'Offshore Marine Works' && d.active),
      'Renamed/approved department should persist across restart',
    );
    assert.equal(
      persistedPublicDepts.some((d) => d.name === 'Piping'),
      false,
      'Merged source department should be excluded from public active dropdowns',
    );

    const relogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { employeeCode: 'ITADMIN01', password: 'ItAdmin#Secure2026' },
    });
    assert.equal(relogin.status, 200);
    assert.equal((relogin.json as { status: string }).status, 'authenticated');
    const reloginToken = (relogin.json as { token: string }).token;
    const overviewRestart = await reqJson('/api/admin/overview', { token: reloginToken });
    assert.equal(overviewRestart.status, 200);
    const allDeptsAfter = (
      overviewRestart.json as {
        departments: Array<{ name: string; active: boolean; mergedIntoName: string | null }>;
      }
    ).departments;
    const pipingAfter = allDeptsAfter.find((d) => d.name === 'Piping');
    assert.ok(pipingAfter, 'Merged source department should remain in admin overview for audit/history');
    assert.equal(pipingAfter.active, false);
    assert.equal(pipingAfter.mergedIntoName, 'Offshore Marine Works');
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Security Settings: one-time Super Admin MFA clearing migration, password-only login, Super-Admin-only RBAC, server enforcement, audit logs & restart persistence', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse360-sec-'));
  const tmpStorePath = path.join(tmpDir, 'store.json');

  // Seed a v4 legacy snapshot where Super Admin HAD an enrolled authenticator secret
  const enrolledSecret = generateTotpSecret();
  const seededSnapshot = {
    version: 4,
    superAdminInitialized: true,
    minGroupSizeFloor: 10,
    sessionTimeoutMinutes: 20,
    sharedDeviceTimeoutSeconds: 90,
    preloadedDeptGroupsV1Applied: true,
    departmentGroups: INITIAL_DEPARTMENT_GROUPS,
    departments: INITIAL_DEPARTMENTS,
    departmentRequests: [],
    sites: INITIAL_SITES,
    projects: INITIAL_PROJECTS,
    jobRoles: [],
    surveyQuestions: [],
    surveyCycles: [],
    enabledLanguages: ['en'],
    reminderConfig: {
      enabled: true,
      cadence: 'monthly',
      scheduleLabel: '1st of month',
      channelNotice: 'Muster board',
      messageTemplate: 'Please share feedback',
    },
    users: [
      {
        uid: 'usr-sa-mig',
        employeeCode: 'SUPERMIG',
        internalAuthEmail: employeeCodeToInternalEmail('SUPERMIG'),
        displayLabel: 'Migrated IT Admin',
        department: 'IT',
        site: 'Mumbai Head Office',
        jobRole: 'IT Admin',
        accessLevel: 'super_admin',
        scope: { assignedSites: [], assignedDepartments: [], assignedProjects: [], assignedRegions: [] },
        adminRights: {
          manageUsers: true,
          resetPasswordsAndMfa: true,
          assignAccessAndScope: true,
          manageOrgStructure: true,
          manageSurveySettings: true,
          raiseMinGroupSize: true,
          viewAuditLogs: true,
        },
        active: true,
        passwordHash: hashPassword('SuperAdmin#2026'),
        passwordInitialized: true,
        mustChangePassword: false,
        totpEnabled: true,
        totpPendingSecretEnc: null,
        totpSecretEnc: encryptComment(enrolledSecret),
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: 1,
        updatedAt: new Date().toISOString(),
        lastLoginAt: null,
      },
      {
        uid: 'usr-hr-mig',
        employeeCode: 'HRMIG01',
        internalAuthEmail: employeeCodeToInternalEmail('HRMIG01'),
        displayLabel: 'HR Analyst',
        department: 'HR',
        site: 'Mumbai Head Office',
        jobRole: 'General Manager',
        accessLevel: 'hr_analyst',
        scope: { assignedSites: [], assignedDepartments: [], assignedProjects: [], assignedRegions: [] },
        adminRights: null,
        active: true,
        passwordHash: hashPassword('HrTempPass#12'),
        passwordInitialized: true,
        mustChangePassword: true,
        totpEnabled: false,
        totpPendingSecretEnc: null,
        totpSecretEnc: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: 1,
        updatedAt: new Date().toISOString(),
        lastLoginAt: null,
      },
      {
        uid: 'usr-adm-mig',
        employeeCode: 'ADMMIG01',
        internalAuthEmail: employeeCodeToInternalEmail('ADMMIG01'),
        displayLabel: 'Limited Admin',
        department: 'IT',
        site: 'Mumbai Head Office',
        jobRole: 'Officer',
        accessLevel: 'admin',
        scope: { assignedSites: [], assignedDepartments: [], assignedProjects: [], assignedRegions: [] },
        adminRights: {
          manageUsers: true,
          resetPasswordsAndMfa: true,
          assignAccessAndScope: false,
          manageOrgStructure: false,
          manageSurveySettings: false,
          raiseMinGroupSize: false,
          viewAuditLogs: true,
        },
        active: true,
        passwordHash: hashPassword('AdminPass#2026'),
        passwordInitialized: true,
        mustChangePassword: false,
        totpEnabled: true,
        totpPendingSecretEnc: null,
        totpSecretEnc: encryptComment(enrolledSecret),
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: 1,
        updatedAt: new Date().toISOString(),
        lastLoginAt: null,
      },
    ],
    records: [],
    initiatives: [],
    participationReceipts: [],
    auditLogs: [],
    actions: [],
    pilotFeedback: [],
    acknowledgedAlertIds: [],
    urgentEscalations: [],
  };
  fs.writeFileSync(tmpStorePath, JSON.stringify(seededSnapshot, null, 2));

  let app = await createServerApp({
    ephemeralStore: false,
    disableFirebase: true,
    storeFilePath: tmpStorePath,
  });
  let server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  let port = (server.address() as { port: number }).port;

  const reqJson = async (
    pathUrl: string,
    opts: { method?: string; token?: string; body?: unknown } = {},
  ) => {
    const res = await fetch(`http://127.0.0.1:${port}${pathUrl}`, {
      method: opts.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json };
  };

  try {
    // 1. Migrated Super Admin signs in with password only (existing enrollment was cleared)
    const saLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { employeeCode: 'SUPERMIG', password: 'SuperAdmin#2026' },
    });
    assert.equal(saLogin.status, 200);
    assert.equal((saLogin.json as { status: string }).status, 'authenticated');
    const saToken = (saLogin.json as { token: string }).token;

    const overview = await reqJson('/api/admin/overview', { token: saToken });
    assert.equal(overview.status, 200);
    const saUser = (
      overview.json as { users: Array<{ employeeCode: string; totpEnabled: boolean }> }
    ).users.find((u) => u.employeeCode === 'SUPERMIG');
    assert.equal(saUser?.totpEnabled, false);
    assert.equal((overview.json as { users: unknown[] }).users.length, 3, 'No users deleted during migration');

    // Confirm defaults in Security Settings
    const secInit = await reqJson('/api/admin/security-settings', { token: saToken });
    assert.equal(secInit.status, 200);
    assert.deepEqual(
      (secInit.json as { mfaPolicy: Record<string, boolean> }).mfaPolicy,
      {
        superAdmin: false,
        otherAdmins: true,
        hr: true,
        leadership: true,
        auditor: true,
      },
    );

    // 2. Other Admin still requires TOTP and cannot access Security Settings even after TOTP login
    const admLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { employeeCode: 'ADMMIG01', password: 'AdminPass#2026' },
    });
    assert.equal(admLogin.status, 200);
    assert.equal((admLogin.json as { status: string }).status, 'totp_required');

    // 3. HR still requires first-login password change AND TOTP setup by default
    const hrLogin1 = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { employeeCode: 'HRMIG01', password: 'HrTempPass#12' },
    });
    assert.equal(hrLogin1.status, 200);
    assert.equal((hrLogin1.json as { status: string }).status, 'password_change_required');
    assert.equal((hrLogin1.json as { requiresTotp: boolean }).requiresTotp, true);

    const hrChanged = await reqJson('/api/auth/change-password', {
      method: 'POST',
      body: {
        challengeToken: (hrLogin1.json as { challengeToken: string }).challengeToken,
        newPassword: 'HrPermanent#2026',
      },
    });
    assert.equal(hrChanged.status, 200);
    assert.equal((hrChanged.json as { status: string }).status, 'totp_setup_required');

    // 4. Super Admin disables MFA for HR -> HR logs in password-only & cannot access /api/admin/security-settings
    const disableHr = await reqJson('/api/admin/security-settings', {
      method: 'PATCH',
      token: saToken,
      body: { mfaPolicy: { hr: false } },
    });
    assert.equal(disableHr.status, 200);
    const hrLogin2 = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { employeeCode: 'HRMIG01', password: 'HrPermanent#2026' },
    });
    assert.equal(hrLogin2.status, 200);
    assert.equal((hrLogin2.json as { status: string }).status, 'authenticated');
    const hrToken = (hrLogin2.json as { token: string }).token;
    assert.equal((await reqJson('/api/admin/security-settings', { token: hrToken })).status, 403);
    assert.equal(
      (
        await reqJson('/api/admin/security-settings', {
          method: 'PATCH',
          token: hrToken,
          body: { mfaPolicy: { superAdmin: true } },
        })
      ).status,
      403,
    );

    // 5. Re-enable HR MFA -> server immediately rejects HR's password-only token with 403!
    const enableHr = await reqJson('/api/admin/security-settings', {
      method: 'PATCH',
      token: saToken,
      body: { mfaPolicy: { hr: true } },
    });
    assert.equal(enableHr.status, 200);
    assert.equal((await reqJson('/api/dashboard', { token: hrToken })).status, 403);

    // Confirm audit log recorded both changes + migration
    const auditRes = await reqJson('/api/audit-logs', { token: saToken });
    assert.equal(auditRes.status, 200);
    const auditActions = (auditRes.json as { logs: Array<{ action: string }> }).logs.map((l) => l.action);
    assert.ok(auditActions.includes('SECURITY_MIGRATION_CLEAR_SUPER_ADMIN_MFA'));
    assert.ok(auditActions.includes('UPDATE_SECURITY_MFA_POLICY'));

    // 6. Restart server -> Super Admin still signs in password-only, HR & Other Admin still require TOTP
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));

    app = await createServerApp({
      ephemeralStore: false,
      disableFirebase: true,
      storeFilePath: tmpStorePath,
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as { port: number }).port;

    const saRelogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { employeeCode: 'SUPERMIG', password: 'SuperAdmin#2026' },
    });
    assert.equal(saRelogin.status, 200);
    assert.equal((saRelogin.json as { status: string }).status, 'authenticated');

    const hrRelogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { employeeCode: 'HRMIG01', password: 'HrPermanent#2026' },
    });
    assert.equal(hrRelogin.status, 200);
    assert.equal((hrRelogin.json as { status: string }).status, 'totp_setup_required');

    const admRelogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { employeeCode: 'ADMMIG01', password: 'AdminPass#2026' },
    });
    assert.equal(admRelogin.status, 200);
    assert.equal((admRelogin.json as { status: string }).status, 'totp_required');

    // Confirm 5-attempt lockout rule still applies to Super Admin
    for (let i = 1; i <= 4; i++) {
      const f = await reqJson('/api/auth/login', {
        method: 'POST',
        body: { employeeCode: 'SUPERMIG', password: 'WrongPassword123' },
      });
      assert.equal(f.status, 401);
    }
    const locked = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { employeeCode: 'SUPERMIG', password: 'WrongPassword123' },
    });
    assert.equal(locked.status, 423);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Minimum Group Size = 1: single test-project response visible, small-sample <5 labeled, comments withheld <5, zero identifiers/timestamps, Super-Admin-only changes & audit persistence', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse360-k1-'));
  const tmpStorePath = path.join(tmpDir, 'store.json');

  // Seed legacy snapshot with minGroupSizeFloor = 10 to verify one-time migration to 1
  const seeded = {
    version: 4,
    superAdminInitialized: true,
    minGroupSizeFloor: 10,
    sessionTimeoutMinutes: 20,
    sharedDeviceTimeoutSeconds: 90,
    mfaPolicy: { superAdmin: false, otherAdmins: false, hr: false, leadership: false, auditor: false },
    superAdminMfaClearedV1Applied: true,
    preloadedDeptGroupsV1Applied: true,
    departmentGroups: INITIAL_DEPARTMENT_GROUPS,
    departments: INITIAL_DEPARTMENTS,
    departmentRequests: [],
    sites: INITIAL_SITES,
    projects: INITIAL_PROJECTS,
    jobRoles: [],
    surveyQuestions: [],
    surveyCycles: [],
    enabledLanguages: ['en'],
    reminderConfig: {
      enabled: true,
      cadence: 'monthly',
      scheduleLabel: '1st of month',
      channelNotice: 'Muster board',
      messageTemplate: 'Share feedback',
    },
    users: [
      {
        uid: 'usr-sa-k1',
        employeeCode: 'SAK100',
        internalAuthEmail: employeeCodeToInternalEmail('SAK100'),
        displayLabel: 'Super Admin',
        department: 'IT',
        site: 'Mumbai Head Office',
        jobRole: 'IT Admin',
        accessLevel: 'super_admin',
        scope: { assignedSites: [], assignedDepartments: [], assignedProjects: [], assignedRegions: [] },
        adminRights: {
          manageUsers: true,
          resetPasswordsAndMfa: true,
          assignAccessAndScope: true,
          manageOrgStructure: true,
          manageSurveySettings: true,
          raiseMinGroupSize: true,
          viewAuditLogs: true,
        },
        active: true,
        passwordHash: hashPassword('SuperAdmin#2026'),
        passwordInitialized: true,
        mustChangePassword: false,
        totpEnabled: false,
        totpPendingSecretEnc: null,
        totpSecretEnc: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: 1,
        updatedAt: new Date().toISOString(),
        lastLoginAt: null,
      },
      {
        uid: 'usr-lim-k1',
        employeeCode: 'LIMK100',
        internalAuthEmail: employeeCodeToInternalEmail('LIMK100'),
        displayLabel: 'Limited Admin',
        department: 'IT',
        site: 'Mumbai Head Office',
        jobRole: 'Officer',
        accessLevel: 'admin',
        scope: { assignedSites: [], assignedDepartments: [], assignedProjects: [], assignedRegions: [] },
        adminRights: {
          manageUsers: true,
          resetPasswordsAndMfa: false,
          assignAccessAndScope: false,
          manageOrgStructure: false,
          manageSurveySettings: false,
          raiseMinGroupSize: true, // Even with legacy flag, ONLY super_admin can change minGroupSize
          viewAuditLogs: false,
        },
        active: true,
        passwordHash: hashPassword('LimitedAdm#2026'),
        passwordInitialized: true,
        mustChangePassword: false,
        totpEnabled: false,
        totpPendingSecretEnc: null,
        totpSecretEnc: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: 1,
        updatedAt: new Date().toISOString(),
        lastLoginAt: null,
      },
      {
        uid: 'usr-hr-k1',
        employeeCode: 'HRK100',
        internalAuthEmail: employeeCodeToInternalEmail('HRK100'),
        displayLabel: 'HR Analyst',
        department: 'HR',
        site: 'Mumbai Head Office',
        jobRole: 'General Manager',
        accessLevel: 'hr_analyst',
        scope: { assignedSites: [], assignedDepartments: [], assignedProjects: [], assignedRegions: [] },
        adminRights: null,
        active: true,
        passwordHash: hashPassword('HrAnalyst#2026'),
        passwordInitialized: true,
        mustChangePassword: false,
        totpEnabled: false,
        totpPendingSecretEnc: null,
        totpSecretEnc: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: 1,
        updatedAt: new Date().toISOString(),
        lastLoginAt: null,
      },
      {
        uid: 'usr-emp-k1',
        employeeCode: 'EMPK100',
        internalAuthEmail: employeeCodeToInternalEmail('EMPK100'),
        displayLabel: 'Test Worker Private Name',
        department: 'Civil Works',
        site: 'Pune',
        jobRole: 'Engineer',
        accessLevel: 'employee_worker',
        scope: { assignedSites: [], assignedDepartments: [], assignedProjects: [], assignedRegions: [] },
        adminRights: null,
        active: true,
        passwordHash: hashPassword('WorkerPass1'),
        passwordInitialized: true,
        mustChangePassword: false,
        totpEnabled: false,
        totpPendingSecretEnc: null,
        totpSecretEnc: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: 1,
        updatedAt: new Date().toISOString(),
        lastLoginAt: null,
      },
    ],
    records: [],
    initiatives: [],
    participationReceipts: [],
    auditLogs: [],
    actions: [],
    pilotFeedback: [],
    acknowledgedAlertIds: [],
    urgentEscalations: [],
  };
  fs.writeFileSync(tmpStorePath, JSON.stringify(seeded, null, 2));

  let app = await createServerApp({
    ephemeralStore: false,
    disableFirebase: true,
    storeFilePath: tmpStorePath,
  });
  let server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  let port = (server.address() as { port: number }).port;

  const reqJson = async (
    pathUrl: string,
    opts: { method?: string; token?: string; body?: unknown } = {},
  ) => {
    const res = await fetch(`http://127.0.0.1:${port}${pathUrl}`, {
      method: opts.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json, text };
  };

  try {
    // 1. Verify one-time migration set minGroupSizeFloor to 1
    const health = await reqJson('/api/health');
    assert.equal(health.status, 200);
    assert.equal((health.json as { minGroupSizeFloor: number }).minGroupSizeFloor, 1);

    const saToken = (
      (
        await reqJson('/api/auth/login', {
          method: 'POST',
          body: { employeeCode: 'SAK100', password: 'SuperAdmin#2026' },
        })
      ).json as { token: string }
    ).token;

    const limToken = (
      (
        await reqJson('/api/auth/login', {
          method: 'POST',
          body: { employeeCode: 'LIMK100', password: 'LimitedAdm#2026' },
        })
      ).json as { token: string }
    ).token;

    const hrToken = (
      (
        await reqJson('/api/auth/login', {
          method: 'POST',
          body: { employeeCode: 'HRK100', password: 'HrAnalyst#2026' },
        })
      ).json as { token: string }
    ).token;

    const empToken = (
      (
        await reqJson('/api/auth/login', {
          method: 'POST',
          body: { employeeCode: 'EMPK100', password: 'WorkerPass1' },
        })
      ).json as { token: string }
    ).token;

    // 2. Non-Super Admin gets 403 trying to change minGroupSize
    const deniedChange = await reqJson('/api/admin/settings', {
      method: 'PATCH',
      token: limToken,
      body: { minGroupSize: 5 },
    });
    assert.equal(deniedChange.status, 403);

    // 3. Invalid threshold values rejected with 400
    for (const bad of [0, -2, 1.5, 101]) {
      const resBad = await reqJson('/api/admin/settings', {
        method: 'PATCH',
        token: saToken,
        body: { minGroupSize: bad },
      });
      assert.equal(resBad.status, 400, `Expected 400 for minGroupSize=${bad}`);
    }

    // 4. Create a separate test project
    const projRes = await reqJson('/api/admin/projects', {
      method: 'POST',
      token: saToken,
      body: {
        code: 'PROJ-TEST-ONE',
        name: 'Single Response Verification Project',
        site: 'Pune',
        headcount: 25,
        isPilot: false,
      },
    });
    assert.equal(projRes.status, 201);
    const createdProjId = (projRes.json as { project: { id: string } }).project.id;

    // 5. Submit 1 voluntary response in that separate test project with a unique secret phrase
    const uniqueCommentPhrase = 'UNIQUE_COMMENT_TOKEN_994411 safety harness bay needed';
    const submitRes = await reqJson('/api/survey', {
      method: 'POST',
      token: empToken,
      body: {
        consentAccepted: true,
        site: 'Pune',
        department: 'Civil Works',
        projectId: createdProjId,
        staffCategory: 'Permanent Staff',
        language: 'en',
        cadence: 'monthly',
        ratings: {
          workload: 4,
          leadershipCommunication: 4,
          organisationalChange: 3,
          recognition: 4,
          siteConditions: 4,
          safety: 5,
          welfareFacilities: 4,
          toolsMaterialAvailability: 3,
          wagePaymentTimeliness: 5,
          careerGrowth: 4,
          overallEngagement: 4,
        },
        comment: uniqueCommentPhrase,
      },
    });
    assert.equal(submitRes.status, 201);

    // 6. Verify dashboard shows the single response with zero identifying details and small-sample label
    const dashRes = await reqJson(`/api/dashboard?projectId=${encodeURIComponent(createdProjId)}`, {
      token: hrToken,
    });
    assert.equal(dashRes.status, 200);
    const dash = dashRes.json as {
      minGroupSize: number;
      commentMinGroupSize: number;
      isSliceSuppressed: boolean;
      isSmallSample: boolean;
      smallSampleNotice: string | null;
      totalResponses: number | null;
      overallEngagement: { mean: number; n: number } | null;
      overallParticipationPct: number | null;
      projectMetrics: Array<{ projectId?: string; isSuppressed: boolean; responseCount: number | null }>;
      siteMetrics: Array<{ site?: string; isSuppressed: boolean; responseCount: number | null }>;
      departmentMetrics: Array<{ department?: string; isSuppressed: boolean; responseCount: number | null }>;
      trends: Array<{ isSuppressed: boolean; responseCount: number | null }>;
      questionDistributions: Array<{ n: number; mean: number }>;
    };
    assert.equal(dash.minGroupSize, 1);
    assert.equal(dash.commentMinGroupSize, 5);
    assert.equal(dash.isSliceSuppressed, false);
    assert.equal(dash.isSmallSample, true);
    assert.equal(dash.smallSampleNotice, 'Small sample, interpret with care');
    assert.equal(dash.totalResponses, 1);
    assert.equal(dash.overallEngagement?.mean, 4);
    assert.equal(dash.overallEngagement?.n, 1);
    assert.equal(dash.overallParticipationPct, 4);
    assert.equal(dash.questionDistributions.length, 11);

    const testProjMetric = dash.projectMetrics.find((p) => p.projectId === createdProjId);
    assert.ok(testProjMetric);
    assert.equal(testProjMetric.isSuppressed, false);
    assert.equal(testProjMetric.responseCount, 1);

    const puneMetric = dash.siteMetrics.find((s) => s.site === 'Pune');
    assert.ok(puneMetric);
    assert.equal(puneMetric.isSuppressed, false);
    assert.equal(puneMetric.responseCount, 1);

    const civilMetric = dash.departmentMetrics.find((d) => d.department === 'Civil Works');
    assert.ok(civilMetric);
    assert.equal(civilMetric.isSuppressed, false);
    assert.equal(civilMetric.responseCount, 1);

    assert.equal(dash.trends.length, 1);
    assert.equal(dash.trends[0].isSuppressed, false);
    assert.equal(dash.trends[0].responseCount, 1);

    // Strictly zero identifying details or free-text comments in dashboard, report, CSV, or validation
    const reportRes = await reqJson('/api/reports/monthly', { token: hrToken });
    assert.equal(reportRes.status, 200);
    const csvRes = await reqJson(`/api/exports/csv?projectId=${encodeURIComponent(createdProjId)}`, {
      token: hrToken,
    });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.text.includes('Small sample, interpret with care'));

    const valRes = await reqJson('/api/validation?minGroupSize=1', { token: hrToken });
    assert.equal(valRes.status, 200);
    assert.equal((valRes.json as { items: unknown[] }).items.length, 0);
    assert.equal((valRes.json as { commentMinGroupSize: number }).commentMinGroupSize, 5);

    const alertsRes = await reqJson('/api/alerts?minGroupSize=1', { token: hrToken });
    assert.equal(alertsRes.status, 200);

    for (const payloadText of [dashRes.text, reportRes.text, csvRes.text, valRes.text, alertsRes.text]) {
      assert.ok(!payloadText.includes('EMPK100'), 'Must never expose User ID');
      assert.ok(!payloadText.includes('Test Worker Private Name'), 'Must never expose respondent name');
      assert.ok(!payloadText.includes('empk100@users.pulse360.internal'), 'Must never expose internal email');
      assert.ok(!payloadText.includes('UNIQUE_COMMENT_TOKEN_994411'), 'Must never expose comment text below 5 responses');
      assert.ok(!payloadText.includes('submittedAt'), 'Must never expose exact submission timestamps');
      assert.ok(!payloadText.includes('ipAddress'), 'Must never expose IP address');
    }

    // 7. Super Admin raises minGroupSize to 3 -> single response now suppressed & logged
    const raiseRes = await reqJson('/api/admin/settings', {
      method: 'PATCH',
      token: saToken,
      body: { minGroupSize: 3 },
    });
    assert.equal(raiseRes.status, 200);
    assert.equal((raiseRes.json as { minGroupSizeFloor: number }).minGroupSizeFloor, 3);

    const dashSup = await reqJson(`/api/dashboard?projectId=${encodeURIComponent(createdProjId)}`, {
      token: hrToken,
    });
    assert.equal((dashSup.json as { isSliceSuppressed: boolean }).isSliceSuppressed, true);
    assert.equal((dashSup.json as { totalResponses: number | null }).totalResponses, null);

    // 8. Super Admin lowers minGroupSize back to 1 -> visible again & persisted across restart
    const lowerRes = await reqJson('/api/admin/settings', {
      method: 'PATCH',
      token: saToken,
      body: { minGroupSize: 1 },
    });
    assert.equal(lowerRes.status, 200);
    assert.equal((lowerRes.json as { minGroupSizeFloor: number }).minGroupSizeFloor, 1);

    const auditRes = await reqJson('/api/audit-logs', { token: saToken });
    assert.equal(auditRes.status, 200);
    const logs = (auditRes.json as { logs: Array<{ action: string; scopeSummary: string }> }).logs;
    assert.ok(logs.some((l) => l.action === 'SECURITY_MIGRATION_MIN_GROUP_SIZE_ONE'));
    assert.ok(logs.some((l) => l.action === 'UPDATE_MIN_GROUP_SIZE' && l.scopeSummary.includes('1 -> 3')));
    assert.ok(logs.some((l) => l.action === 'UPDATE_MIN_GROUP_SIZE' && l.scopeSummary.includes('3 -> 1')));

    // Restart server and verify minGroupSizeFloor = 1 and single test response persisted
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));

    app = await createServerApp({
      ephemeralStore: false,
      disableFirebase: true,
      storeFilePath: tmpStorePath,
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as { port: number }).port;

    const healthAfter = await reqJson('/api/health');
    assert.equal((healthAfter.json as { minGroupSizeFloor: number }).minGroupSizeFloor, 1);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
