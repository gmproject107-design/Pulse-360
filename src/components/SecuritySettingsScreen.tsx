import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  ShieldCheck,
  Smartphone,
  Timer,
} from 'lucide-react';
import {
  fetchSecuritySettings,
  updateSecuritySettings,
  type SecuritySettingsPayload,
} from '../lib/api';
import type { MfaPolicy } from '../shared/types';

interface Props {
  onPolicyUpdated: () => void;
  onForceSignOut?: () => void;
}

interface PolicyRowConfig {
  key: keyof MfaPolicy;
  title: string;
  rolesDetail: string;
  description: string;
}

const POLICY_ROWS: PolicyRowConfig[] = [
  {
    key: 'superAdmin',
    title: 'Super Admin',
    rolesDetail: 'IT Admin / primary Super Admin accounts',
    description:
      'When set to Not required, Super Admin signs in with User ID and password only and any saved authenticator enrolment is cleared.',
  },
  {
    key: 'otherAdmins',
    title: 'Other Admins',
    rolesDetail: 'Limited Admin accounts',
    description:
      'Controls whether Limited Admin accounts must verify a 6-digit authenticator code after password sign-in.',
  },
  {
    key: 'hr',
    title: 'HR',
    rolesDetail: 'HR Analyst and HR Site Partner',
    description:
      'Controls whether HR accounts must verify a 6-digit authenticator code after password sign-in.',
  },
  {
    key: 'leadership',
    title: 'Leadership',
    rolesDetail: 'CXO/Director, HSE Head, Regional, Site, Dept & Project Managers',
    description:
      'Controls whether leadership and management accounts must verify a 6-digit authenticator code after password sign-in.',
  },
  {
    key: 'auditor',
    title: 'Auditor',
    rolesDetail: 'Compliance Auditor accounts',
    description:
      'Controls whether Auditor accounts must verify a 6-digit authenticator code after password sign-in.',
  },
];

export const SecuritySettingsScreen: React.FC<Props> = ({
  onPolicyUpdated,
  onForceSignOut,
}) => {
  const [data, setData] = useState<SecuritySettingsPayload | null>(null);
  const [draftPolicy, setDraftPolicy] = useState<MfaPolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<keyof MfaPolicy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmEnableSuperAdmin, setConfirmEnableSuperAdmin] = useState(false);
  const [reauthNeeded, setReauthNeeded] = useState(false);

  const load = () => {
    setLoading(true);
    setError(null);
    fetchSecuritySettings()
      .then((res) => {
        setData(res);
        setDraftPolicy(res.mfaPolicy);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load Security Settings.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const applyPolicyChange = async (key: keyof MfaPolicy, nextValue: boolean) => {
    setSavingKey(key);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await updateSecuritySettings({ [key]: nextValue });
      setDraftPolicy(res.mfaPolicy);
      setData((prev) =>
        prev
          ? {
              ...prev,
              mfaPolicy: res.mfaPolicy,
              superAdminEnrolledCount: res.superAdminEnrolledCount,
              updatedAt: res.updatedAt,
            }
          : prev,
      );
      setConfirmEnableSuperAdmin(false);
      if (res.reauthRequired) {
        setReauthNeeded(true);
        setStatusMsg(
          'Saved and logged. Authenticator verification is now required for Super Admin — sign out and sign in again to enroll Google Authenticator.',
        );
      } else {
        setReauthNeeded(false);
        const clearedNote =
          res.clearedSuperAdminEnrollments > 0
            ? ` Cleared ${res.clearedSuperAdminEnrollments} saved Super Admin authenticator enrolment(s).`
            : '';
        setStatusMsg(
          res.changes.length > 0
            ? `Security setting saved and recorded in the audit log: ${res.changes.join(', ')}.${clearedNote}`
            : 'No change required.',
        );
      }
      onPolicyUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save security setting.');
    } finally {
      setSavingKey(null);
    }
  };

  const handleToggle = (key: keyof MfaPolicy) => {
    if (!draftPolicy || savingKey) return;
    const nextValue = !draftPolicy[key];
    if (key === 'superAdmin' && nextValue) {
      setConfirmEnableSuperAdmin(true);
      return;
    }
    void applyPolicyChange(key, nextValue);
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
        Loading Security Settings...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
        {error}
      </div>
    );
  }

  if (!data || !draftPolicy) return null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
              <ShieldCheck className="h-5 w-5 text-teal-600 dark:text-teal-400" />
              Security Settings
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Super Admin only. Control whether each role must enter an authenticator-app code during sign-in. Changes are enforced on the server immediately and recorded in the audit log.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Lock className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            Server-Enforced Policy
          </span>
        </div>
      </div>

      {/* Feedback banners */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
        >
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
          {reauthNeeded && onForceSignOut && (
            <button
              type="button"
              onClick={onForceSignOut}
              className="min-h-[36px] rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              Sign Out Now
            </button>
          )}
        </div>
      )}

      {/* Confirmation prompt when turning Super Admin authenticator back ON */}
      {confirmEnableSuperAdmin && (
        <div
          role="alertdialog"
          aria-labelledby="confirm-sa-mfa-title"
          className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-100"
        >
          <div id="confirm-sa-mfa-title" className="flex items-center gap-2 text-sm font-bold">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            Require authenticator code for Super Admin?
          </div>
          <p className="leading-relaxed">
            Because this rule is enforced immediately on the server, you will need to sign in again and enroll an authenticator app before continuing to use admin screens.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={savingKey === 'superAdmin'}
              onClick={() => void applyPolicyChange('superAdmin', true)}
              className="min-h-[38px] rounded-lg bg-amber-700 px-4 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
            >
              {savingKey === 'superAdmin' ? 'Saving...' : 'Yes, Require Authenticator'}
            </button>
            <button
              type="button"
              disabled={savingKey === 'superAdmin'}
              onClick={() => setConfirmEnableSuperAdmin(false)}
              className="min-h-[38px] rounded-lg border border-amber-300 bg-white px-4 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Per-role Authenticator switches */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Smartphone className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            Authenticator-App Verification by Role
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            Toggle any role between <strong>Required</strong> and <strong>Not required</strong>. Updates take effect immediately on login and protected API routes.
          </p>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {POLICY_ROWS.map((row) => {
            const isRequired = draftPolicy[row.key];
            const isSaving = savingKey === row.key;
            return (
              <div
                key={row.key}
                className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      {row.title}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                        isRequired
                          ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {isRequired ? 'Required' : 'Not required'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {row.rolesDetail}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    {row.description}
                  </p>
                </div>

                <div className="flex items-center gap-3 sm:shrink-0">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {isSaving ? 'Saving...' : isRequired ? 'Required' : 'Not required'}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isRequired}
                    aria-label={`${row.title} authenticator requirement`}
                    data-testid={`mfa-toggle-${row.key}`}
                    disabled={Boolean(savingKey)}
                    onClick={() => handleToggle(row.key)}
                    className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-teal-500 focus:ring-offset-2 disabled:opacity-60 dark:focus:ring-offset-slate-900 ${
                      isRequired ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                        isRequired ? 'translate-x-5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              </div>
            );
          })}

          {/* Informational row for Employees/Workers */}
          <div className="flex flex-col justify-between gap-2 bg-slate-50/70 px-5 py-3.5 dark:bg-slate-950/40 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  Employees / Workers
                </span>
                <span className="rounded bg-slate-200/80 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  Not required
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Always signs in with User ID and password only (minimum 8 characters).
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Unchanged security safeguards summary */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
            <KeyRound className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            Password Policy (Unchanged)
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Minimum {data.passwordPolicy.employeeMinLength} characters for employees and{' '}
            {data.passwordPolicy.privilegedMinLength} characters for Admin, HR, and leadership. First-login password change stays mandatory.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
            <Lock className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            Account Lockout (Unchanged)
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Locks automatically for {data.lockoutPolicy.durationMinutes} minutes after{' '}
            {data.lockoutPolicy.maxFailedAttempts} failed sign-in attempts.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
            <Timer className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            Session Timeouts (Unchanged)
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Idle sign-out after {data.sessionTimeoutMinutes} min (and {data.sharedDeviceTimeoutSeconds}s on shared site devices). Minimum group size: k&ge;{data.minGroupSizeFloor} (comments hidden under 5).
          </p>
        </div>
      </div>
    </div>
  );
};
