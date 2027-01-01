import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  Languages,
  Lock,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import type { PublicOrgPayload } from '../lib/api';
import {
  changeFirstLoginPassword,
  loginWithEmployeeCode,
  setupInitialSuperAdmin,
  verifyTotpChallenge,
} from '../lib/api';
import {
  syncFirebaseMappedEmployeeAuth,
  updateFirebaseMappedEmployeePassword,
} from '../lib/firebase';
import { LOGIN_I18N } from '../lib/i18n';
import type { AccessLevel, SupportedLanguage, UserSessionProfile } from '../shared/types';
import { PWAInstallButton } from './PWAInstallButton';
import { SearchableDepartmentSelect } from './SearchableDepartmentSelect';

interface Props {
  org: PublicOrgPayload;
  onAuthenticated: (
    profile: UserSessionProfile,
    token: string,
    sharedDevice: boolean,
    preferredLanguage: SupportedLanguage,
  ) => void;
  onOrgUpdated: () => void;
}

type Stage =
  | { kind: 'login' }
  | { kind: 'super_admin_setup' }
  | {
      kind: 'change_password';
      challengeToken: string;
      employeeCode: string;
      accessLevel: AccessLevel;
      minPasswordLength: number;
      requiresTotp: boolean;
    }
  | {
      kind: 'totp_setup';
      challengeToken: string;
      employeeCode: string;
      secret: string;
      otpauthUri: string;
    }
  | {
      kind: 'totp_verify';
      challengeToken: string;
      employeeCode: string;
    };

export const LoginScreen: React.FC<Props> = ({ org, onAuthenticated, onOrgUpdated }) => {
  const [stage, setStage] = useState<Stage>(() =>
    org.superAdminInitialized ? { kind: 'login' } : { kind: 'super_admin_setup' },
  );

  // Sync stage when org finishes bootstrapping
  useEffect(() => {
    if (org.superAdminInitialized && stage.kind === 'super_admin_setup') {
      setStage({ kind: 'login' });
    }
  }, [org.superAdminInitialized, stage.kind]);

  // Language selector (defaults from ?lang= QR param if present or org default)
  const [selectedLang, setSelectedLang] = useState<SupportedLanguage>(() => {
    if (typeof window !== 'undefined') {
      const urlLang = new URLSearchParams(window.location.search).get('lang');
      if (urlLang && org.languages.some((l) => l.code === urlLang)) {
        return urlLang as SupportedLanguage;
      }
    }
    return org.languages[0]?.code ?? 'en';
  });
  const copy = LOGIN_I18N[selectedLang] ?? LOGIN_I18N.en;

  // Privacy Notice modal
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);

  // Shared Device mode
  const [sharedDeviceMode, setSharedDeviceMode] = useState(false);

  // Login form state
  const [employeeCode, setEmployeeCode] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Super Admin setup state (default Job Title = IT Admin, no hardcoded password)
  const [setupCode, setSetupCode] = useState('ITADMIN01');
  const [setupLabel, setSetupLabel] = useState('');
  const [setupRole, setSetupRole] = useState(
    org.jobRoles.includes('IT Admin') ? 'IT Admin' : (org.jobRoles[0] ?? 'IT Admin'),
  );
  const [setupDepartment, setSetupDepartment] = useState(
    org.departments.find((d) => d.name === 'IT' && d.active)?.name ??
      org.departments.find((d) => d.active)?.name ??
      'IT',
  );
  const [setupSite, setSetupSite] = useState(
    org.sites.find((s) => s.active)?.name ?? 'Mumbai Head Office',
  );
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);

  // Forced password change state
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  // TOTP code & QR state
  const [totpCode, setTotpCode] = useState('');
  const [totpQrDataUrl, setTotpQrDataUrl] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (stage.kind === 'totp_setup' && stage.otpauthUri) {
      void QRCode.toDataURL(stage.otpauthUri, { width: 200, margin: 1 }).then(setTotpQrDataUrl);
    } else {
      setTotpQrDataUrl('');
    }
  }, [stage]);

  const handleSuperAdminBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setupPassword.length < 12) {
      setError('IT Admin password must be at least 12 characters.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await setupInitialSuperAdmin({
        employeeCode: setupCode,
        displayLabel: setupLabel,
        jobRole: setupRole,
        department: setupDepartment,
        site: setupSite,
        password: setupPassword,
        sharedDeviceMode,
      });
      const createdCode =
        res.status === 'authenticated' ? res.profile.employeeCode : res.employeeCode;
      await syncFirebaseMappedEmployeeAuth({
        employeeCode: createdCode,
        password: setupPassword,
        createIfMissing: true,
      }).catch(() => {});
      onOrgUpdated();
      if (res.status === 'authenticated') {
        onAuthenticated(res.profile, res.token, sharedDeviceMode, selectedLang);
        return;
      }
      if (res.status === 'totp_setup_required') {
        setTotpCode('');
        setStage({
          kind: 'totp_setup',
          challengeToken: res.challengeToken,
          employeeCode: res.employeeCode,
          secret: res.secret,
          otpauthUri: res.otpauthUri,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create initial IT Admin.');
    } finally {
      setBusy(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await loginWithEmployeeCode({
        employeeCode,
        password,
        sharedDeviceMode,
      });
      if (res.status === 'authenticated') {
        await syncFirebaseMappedEmployeeAuth({
          employeeCode,
          password,
          createIfMissing: true,
        }).catch(() => {});
        onAuthenticated(res.profile, res.token, sharedDeviceMode, selectedLang);
        return;
      }
      if (res.status === 'password_change_required') {
        setNewPassword('');
        setConfirmNewPassword('');
        setStage({
          kind: 'change_password',
          challengeToken: res.challengeToken,
          employeeCode: res.employeeCode,
          accessLevel: res.accessLevel,
          minPasswordLength: res.minPasswordLength,
          requiresTotp: res.requiresTotp,
        });
        return;
      }
      if (res.status === 'totp_setup_required') {
        setTotpCode('');
        setStage({
          kind: 'totp_setup',
          challengeToken: res.challengeToken,
          employeeCode: res.employeeCode,
          secret: res.secret,
          otpauthUri: res.otpauthUri,
        });
        return;
      }
      if (res.status === 'totp_required') {
        setTotpCode('');
        setStage({
          kind: 'totp_verify',
          challengeToken: res.challengeToken,
          employeeCode: res.employeeCode,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (stage.kind !== 'change_password') return;
    setError(null);
    if (newPassword.length < stage.minPasswordLength) {
      setError(`New password must be at least ${stage.minPasswordLength} characters.`);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await changeFirstLoginPassword({
        challengeToken: stage.challengeToken,
        newPassword,
      });
      await updateFirebaseMappedEmployeePassword(stage.employeeCode, newPassword).catch(() => {});
      if (res.status === 'authenticated') {
        onAuthenticated(res.profile, res.token, sharedDeviceMode, selectedLang);
        return;
      }
      if (res.status === 'totp_setup_required') {
        setTotpCode('');
        setStage({
          kind: 'totp_setup',
          challengeToken: res.challengeToken,
          employeeCode: res.employeeCode,
          secret: res.secret,
          otpauthUri: res.otpauthUri,
        });
        return;
      }
      if (res.status === 'totp_required') {
        setTotpCode('');
        setStage({
          kind: 'totp_verify',
          challengeToken: res.challengeToken,
          employeeCode: res.employeeCode,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setBusy(false);
    }
  };

  const handleTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (stage.kind !== 'totp_setup' && stage.kind !== 'totp_verify') return;
    setError(null);
    setBusy(true);
    try {
      const res = await verifyTotpChallenge({
        challengeToken: stage.challengeToken,
        code: totpCode.trim(),
      });
      onAuthenticated(res.profile, res.token, sharedDeviceMode, selectedLang);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authenticator verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900 dark:bg-slate-950 dark:text-slate-100 sm:px-6 lg:py-10">
      <div className="mx-auto max-w-lg">
        {/* Top Bar: Pulse360 Name + Language Selector */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-teal-400 dark:bg-slate-800">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                Pulse360
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-400">{copy.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900">
              <Languages className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <label htmlFor="login-language-select" className="sr-only">
                {copy.languageLabel}
              </label>
              <select
                id="login-language-select"
                aria-label={copy.languageLabel}
                value={selectedLang}
                onChange={(e) => setSelectedLang(e.target.value as SupportedLanguage)}
                className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none dark:text-slate-100"
              >
                {org.languages.map((lang) => (
                  <option
                    key={lang.code}
                    value={lang.code}
                    className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {lang.nativeName} ({lang.name})
                  </option>
                ))}
              </select>
            </div>
            <PWAInstallButton />
          </div>
        </div>

        {/* Main Responsive Auth Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {stage.kind === 'super_admin_setup' && (
            <form onSubmit={handleSuperAdminBootstrap} className="space-y-4">
              <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <ShieldCheck className="h-4 w-4 text-teal-600" />
                  One-Time IT Admin Setup
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  No IT Admin (Super Admin) has been registered yet. Create the primary IT Admin account below; this setup locks permanently once claimed.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="setup-emp-code" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    IT Admin User ID
                  </label>
                  <input
                    id="setup-emp-code"
                    type="text"
                    required
                    value={setupCode}
                    onChange={(e) => setSetupCode(e.target.value.toUpperCase())}
                    placeholder="e.g. ITADMIN01"
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label htmlFor="setup-role" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Job Title
                  </label>
                  <select
                    id="setup-role"
                    value={setupRole}
                    onChange={(e) => setSetupRole(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {(org.jobRoles.includes('IT Admin')
                      ? org.jobRoles
                      : ['IT Admin', ...org.jobRoles]
                    ).map((jr) => (
                      <option key={jr} value={jr}>
                        {jr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="setup-label" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Display Alias / Name
                </label>
                <input
                  id="setup-label"
                  type="text"
                  required
                  value={setupLabel}
                  onChange={(e) => setSetupLabel(e.target.value)}
                  placeholder="e.g. Lead IT Administrator"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <SearchableDepartmentSelect
                    label="Department"
                    required
                    value={setupDepartment}
                    onChange={setSetupDepartment}
                    departments={org.departments.filter((d) => d.active)}
                    departmentGroups={org.departmentGroups}
                    testId="setup-department-select"
                  />
                </div>
                <div>
                  <label htmlFor="setup-site" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Site
                  </label>
                  <select
                    id="setup-site"
                    value={setupSite}
                    onChange={(e) => setSetupSite(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {org.sites.filter((s) => s.active).map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name} ({s.region})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="setup-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Password (min 12 chars)
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="setup-password"
                      type={showSetupPassword ? 'text' : 'password'}
                      required
                      minLength={12}
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 pr-10 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <button
                      type="button"
                      aria-label={showSetupPassword ? copy.hidePassword : copy.showPassword}
                      onClick={() => setShowSetupPassword((v) => !v)}
                      className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400"
                    >
                      {showSetupPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor="setup-confirm" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Confirm Password
                  </label>
                  <input
                    id="setup-confirm"
                    type={showSetupPassword ? 'text' : 'password'}
                    required
                    minLength={12}
                    value={setupConfirm}
                    onChange={(e) => setSetupConfirm(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                <ShieldCheck className="h-4 w-4" />
                {busy ? 'Creating IT Admin...' : 'Create IT Admin Account'}
              </button>
            </form>
          )}

          {stage.kind === 'login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <UserCheck className="h-4 w-4 text-teal-600" />
                  {copy.signInHeading}
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  {copy.signInSubheading}
                </p>
              </div>

              <div>
                <label htmlFor="login-employee-code" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {copy.userIdLabel}
                </label>
                <input
                  id="login-employee-code"
                  type="text"
                  required
                  autoComplete="username"
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
                  placeholder={copy.userIdPlaceholder}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm uppercase text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {copy.passwordLabel}
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={copy.passwordPlaceholder}
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 pr-11 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <button
                    type="button"
                    id="toggle-password-visibility"
                    aria-label={showPassword ? copy.hidePassword : copy.showPassword}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={sharedDeviceMode}
                  onChange={(e) => setSharedDeviceMode(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                <span>
                  {copy.sharedDevice} ({org.sharedDeviceTimeoutSeconds}s)
                </span>
              </label>

              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                <Lock className="h-4 w-4" />
                {busy ? copy.verifyingCta : copy.signInCta}
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <span className="text-slate-600 dark:text-slate-400">{copy.forgotPassword}</span>
                <button
                  type="button"
                  id="privacy-notice-link"
                  onClick={() => setShowPrivacyModal(true)}
                  className="inline-flex items-center gap-1 font-semibold text-teal-700 underline-offset-2 hover:underline dark:text-teal-400"
                >
                  <Shield className="h-3.5 w-3.5" />
                  {copy.privacyNoticeLink}
                </button>
              </div>
            </form>
          )}

          {stage.kind === 'change_password' && (
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <KeyRound className="h-4 w-4 text-amber-600" />
                  First-Login Password Update Required ({stage.employeeCode})
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Your temporary password must be changed before continuing. Minimum length:{' '}
                  <strong>{stage.minPasswordLength} characters</strong>.
                </p>
              </div>

              <div>
                <label htmlFor="new-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  New Permanent Password (min {stage.minPasswordLength} chars)
                </label>
                <div className="relative mt-1">
                  <input
                    id="new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={stage.minPasswordLength}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 pr-10 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <button
                    type="button"
                    aria-label={showNewPassword ? copy.hidePassword : copy.showPassword}
                    onClick={() => setShowNewPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-500"
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="confirm-new-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Confirm New Password
                </label>
                <input
                  id="confirm-new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={stage.minPasswordLength}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStage({ kind: 'login' });
                  }}
                  className="min-h-[44px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[48px] flex-1 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600"
                >
                  {busy ? 'Saving Password...' : 'Save Password & Continue'}
                </button>
              </div>
            </form>
          )}

          {(stage.kind === 'totp_setup' || stage.kind === 'totp_verify') && (
            <form onSubmit={handleTotpSubmit} className="space-y-4">
              <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <KeyRound className="h-4 w-4 text-teal-600" />
                  {stage.kind === 'totp_setup'
                    ? `Set Up Authenticator App (${stage.employeeCode})`
                    : `Authenticator Code Required (${stage.employeeCode})`}
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  {stage.kind === 'totp_setup'
                    ? 'Scan this QR code in Google Authenticator, Microsoft Authenticator, or 1Password, then enter the 6-digit code.'
                    : 'Enter the current 6-digit code from your authenticator app.'}
                </p>
              </div>

              {stage.kind === 'totp_setup' && (
                <div className="flex flex-col items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950 sm:flex-row">
                  {totpQrDataUrl && (
                    <img
                      src={totpQrDataUrl}
                      alt="TOTP Authenticator QR Code"
                      className="h-36 w-36 rounded-lg border border-slate-200 bg-white p-1.5"
                    />
                  )}
                  <div className="min-w-0 flex-1 text-xs">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">Manual Setup Secret</div>
                    <div
                      data-testid="totp-manual-secret"
                      className="mt-1 break-all rounded border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs font-bold tracking-wider text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                      {stage.secret}
                    </div>
                    <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                      Account: Pulse360:{stage.employeeCode} · Time-based (30s)
                    </p>
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="totp-code-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  6-Digit Authenticator Code
                </label>
                <input
                  id="totp-code-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="mt-1.5 min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3 text-center font-mono text-lg tracking-widest text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="flex gap-2">
                {org.superAdminInitialized && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setStage({ kind: 'login' });
                    }}
                    className="min-h-[44px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={busy || totpCode.length !== 6}
                  className="min-h-[48px] flex-1 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600"
                >
                  {busy ? 'Verifying Code...' : 'Verify Authenticator Code'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Footer link on setup/other stages too */}
        {stage.kind !== 'login' && (
          <div className="mt-4 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{copy.forgotPassword}</span>
            <button
              type="button"
              onClick={() => setShowPrivacyModal(true)}
              className="font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              {copy.privacyNoticeLink}
            </button>
          </div>
        )}
      </div>

      {/* Privacy Notice Modal */}
      {showPrivacyModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="privacy-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-teal-600" />
                <h2 id="privacy-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
                  {copy.privacyNoticeTitle}
                </h2>
              </div>
              <button
                type="button"
                aria-label={copy.privacyNoticeClose}
                onClick={() => setShowPrivacyModal(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ul className="mt-4 space-y-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              {copy.privacyNoticePoints.map((pt, i) => (
                <li
                  key={i}
                  className="rounded-lg border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950"
                >
                  {pt}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setShowPrivacyModal(false)}
              className="mt-5 min-h-[44px] w-full rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
            >
              {copy.privacyNoticeClose}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
