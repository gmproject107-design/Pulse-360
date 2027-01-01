import React, { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import type { PublicOrgPayload } from '../lib/api';
import {
  fetchGovernanceData,
  submitPilotFeedback,
  triggerRefreshNow,
} from '../lib/api';
import type {
  PilotFeedbackRecord,
  ScheduledRefreshState,
  SuccessMetrics,
  UserSessionProfile,
} from '../shared/types';

interface Props {
  org: PublicOrgPayload;
  profile: UserSessionProfile;
  minGroupSize: number;
}

export const GovernanceScreen: React.FC<Props> = ({
  org,
  profile,
  minGroupSize,
}) => {
  const [successMetrics, setSuccessMetrics] = useState<SuccessMetrics | null>(null);
  const [pilotSummary, setPilotSummary] = useState<{
    cohortSites: string[];
    responsesCount: number;
    avgTrustScore: number | null;
    avgUsabilityScore: number | null;
    avgConsentClarity: number | null;
    avgLanguageEase: number | null;
    recommendRatePct: number | null;
    feedbackEntries: PilotFeedbackRecord[];
  } | null>(null);
  const [refreshState, setRefreshState] = useState<ScheduledRefreshState | null>(null);

  // Pilot form
  const [cohortSite, setCohortSite] = useState(org.pilotSites[0] ?? 'Mumbai Head Office');
  const [trustScore, setTrustScore] = useState(5);
  const [usabilityScore, setUsabilityScore] = useState(5);
  const [clarityOfConsent, setClarityOfConsent] = useState(5);
  const [languageEaseScore, setLanguageEaseScore] = useState(5);
  const [wouldRecommend, setWouldRecommend] = useState(true);
  const [note, setNote] = useState('');
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);

  const load = () => {
    fetchGovernanceData(minGroupSize).then((res) => {
      setSuccessMetrics(res.successMetrics);
      setPilotSummary(res.pilotSummary);
      setRefreshState(res.refreshState);
    });
  };

  useEffect(() => {
    load();
  }, [minGroupSize]);

  const handlePilotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedMsg(null);
    await submitPilotFeedback({
      cohortSite,
      trustScore,
      usabilityScore,
      clarityOfConsent,
      languageEaseScore,
      wouldRecommend,
      note,
    });
    setNote('');
    setSubmittedMsg('Pilot trust & usability rating recorded anonymously.');
    load();
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <ShieldCheck className="h-5 w-5 text-teal-600" />
          Governance, Privacy Rules & User Guide
        </div>
        <p className="mt-1 text-xs text-slate-600">
          Mandatory safeguards protecting employees, site workers, and subcontractors across all 15 EPC sites.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
            <div className="font-bold text-slate-900">1. Voluntary Consent & Isolation</div>
            <p className="mt-1 leading-relaxed text-slate-600">
              Participation is strictly voluntary. Login tracks only an unlinked HMAC receipt (&ldquo;already submitted&rdquo;) with zero foreign key to your ratings or comments.
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
            <div className="font-bold text-slate-900">2. AES-256-GCM & PII Redaction</div>
            <p className="mt-1 leading-relaxed text-slate-600">
              Names, Indian phone numbers (+91), emails, Aadhaar/PAN, and gatepass IDs are scrubbed before AES-256-GCM encryption and Gemini translation.
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
            <div className="font-bold text-slate-900">3. Small-Sample Care &amp; Comment Floor</div>
            <p className="mt-1 leading-relaxed text-slate-600">
              Minimum group size is set to k={minGroupSize} (Super Admin configurable from 1 upwards). Groups under 5 responses are labeled &ldquo;Small sample, interpret with care&rdquo;, and free-text comments stay withheld below 5 responses. Encrypted comments auto-purge after 12 months.
            </p>
          </div>
        </div>
      </div>

      {/* Success Metrics (visible for non-Employee/Admin/Auditor) */}
      {successMetrics && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900">
            Program Success Metrics
          </h3>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-6">
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
              <div className="text-slate-500">Participation</div>
              <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900">
                {successMetrics.participationRatePct === null ? (
                  <span className="text-xs font-semibold text-slate-500">Not enough responses yet</span>
                ) : (
                  `${successMetrics.participationRatePct}%`
                )}
              </div>
              <div className="text-[11px] text-slate-500">Target {successMetrics.targetParticipationPct}%</div>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
              <div className="text-slate-500">AI Accuracy</div>
              <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900">
                {successMetrics.classificationAccuracyPct === null ? (
                  <span className="text-xs font-semibold text-slate-500">Not enough responses yet</span>
                ) : (
                  `${successMetrics.classificationAccuracyPct}%`
                )}
              </div>
              <div className="text-[11px] text-slate-500">n={successMetrics.validatedSampleCount}</div>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
              <div className="text-slate-500">Time to Insight</div>
              <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900">
                {successMetrics.timeToInsightMinutes === null ? (
                  <span className="text-xs font-semibold text-slate-500">Not enough responses yet</span>
                ) : (
                  `${successMetrics.timeToInsightMinutes}m`
                )}
              </div>
              <div className="text-[11px] text-slate-500">Post-close</div>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
              <div className="text-slate-500">Actions Done</div>
              <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900">
                {successMetrics.actionsCompletedCount}/{successMetrics.actionsTotalCount}
              </div>
              <div className="text-[11px] text-slate-500">Tracked</div>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
              <div className="text-slate-500">Pilot Trust</div>
              <div className="mt-1 font-mono text-base font-bold tabular-nums text-teal-700">
                {successMetrics.employeeTrustScore === null ? (
                  <span className="text-xs font-semibold text-slate-500">Not enough responses yet</span>
                ) : (
                  `${successMetrics.employeeTrustScore} / 5`
                )}
              </div>
              <div className="text-[11px] text-slate-500">Pilot sites</div>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
              <div className="text-slate-500">Privacy Compliance</div>
              <div className="mt-1 font-mono text-base font-bold tabular-nums text-emerald-700">
                {successMetrics.confidentialityCompliancePct}%
              </div>
              <div className="text-[11px] text-slate-500">
                {successMetrics.suppressedCellsCount} masked · {successMetrics.rolledUpGroupsCount} rolled up
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pilot Cohort Summary & Feedback Form */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6">
          <h3 className="text-sm font-bold text-slate-900">
            Pilot Cohort: Mumbai Head Office &amp; Project Sites
          </h3>
          <p className="mt-1 text-xs text-slate-600">
            Active Pilot Sites: {org.pilotSites.length > 0 ? org.pilotSites.join(', ') : 'Configured by IT Admin'}.
          </p>
          {pilotSummary && (
            pilotSummary.responsesCount === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs font-semibold text-slate-500">
                Not enough responses yet
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="text-slate-500">Employee Trust</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {pilotSummary.avgTrustScore} / 5
                  </div>
                </div>
                <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="text-slate-500">Mobile Usability</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {pilotSummary.avgUsabilityScore} / 5
                  </div>
                </div>
                <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="text-slate-500">Consent Clarity</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {pilotSummary.avgConsentClarity} / 5
                  </div>
                </div>
                <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="text-slate-500">Language &amp; Voice Ease</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {pilotSummary.avgLanguageEase} / 5
                  </div>
                </div>
              </div>
            )
          )}

          {refreshState && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <div>
                <div className="font-semibold text-slate-900">
                  Scheduled Analytics Refresh: {refreshState.intervalLabel}
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  Last run: {new Date(refreshState.lastRefreshAt).toLocaleString()}
                </div>
              </div>
              {(profile.accessLevel === 'hr_analyst' ||
                profile.accessLevel === 'admin' ||
                profile.accessLevel === 'super_admin') && (
                <button
                  type="button"
                  onClick={() => triggerRefreshNow().then(() => load())}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh Now
                </button>
              )}
            </div>
          )}
        </div>

        {profile.accessLevel !== 'admin' &&
        profile.accessLevel !== 'auditor' &&
        profile.accessLevel !== 'super_admin' ? (
          <form
            onSubmit={handlePilotSubmit}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Submit Pilot Trust & Usability Feedback
            </h3>
            {submittedMsg && (
              <div className="flex items-center gap-2 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                {submittedMsg}
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700">Pilot Site</label>
              <select
                value={cohortSite}
                onChange={(e) => setCohortSite(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              >
                {org.pilotSites.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label>
                <span className="font-semibold text-slate-700">Trust in Anonymity (1–5)</span>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={trustScore}
                  onChange={(e) => setTrustScore(Number(e.target.value))}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-2"
                />
              </label>
              <label>
                <span className="font-semibold text-slate-700">Mobile Usability (1–5)</span>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={usabilityScore}
                  onChange={(e) => setUsabilityScore(Number(e.target.value))}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-2"
                />
              </label>
              <label>
                <span className="font-semibold text-slate-700">Consent Clarity (1–5)</span>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={clarityOfConsent}
                  onChange={(e) => setClarityOfConsent(Number(e.target.value))}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-2"
                />
              </label>
              <label>
                <span className="font-semibold text-slate-700">Language & Voice (1–5)</span>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={languageEaseScore}
                  onChange={(e) => setLanguageEaseScore(Number(e.target.value))}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-2"
                />
              </label>
            </div>
            <label className="flex min-h-[40px] items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={wouldRecommend}
                onChange={(e) => setWouldRecommend(e.target.checked)}
              />
              Would recommend Pulse360 rollout to all 15 EPC sites
            </label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional usability observation (PII scrubbed automatically)..."
              className="w-full rounded-lg border border-slate-300 p-2.5 text-xs"
            />
            <button
              type="submit"
              className="min-h-[44px] w-full rounded-lg bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Submit Pilot Feedback
            </button>
          </form>
        ) : (
          <div className="flex flex-col justify-center rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-600 shadow-sm lg:col-span-6">
            <div className="flex items-center gap-2 font-bold text-slate-900">
              <Lock className="h-4 w-4 text-teal-600" />
              Admin & Auditor Separation of Duties
            </div>
            <p className="mt-2 leading-relaxed">
              Admin and Auditor accounts are barred from viewing individual survey comments or pilot qualitative notes to maintain strict technical separation between user administration, compliance auditing, and employee feedback.
            </p>
          </div>
        )}
      </div>

      {/* Quick User Guide */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <BookOpen className="h-4 w-4 text-teal-600" />
          Field & Office Quick Guide
        </div>
        <div className="mt-3 grid gap-3 text-xs text-slate-600 sm:grid-cols-3">
          <div>
            <strong className="text-slate-900">Site Workers &amp; Subcontractors:</strong> Scan the site gate QR code, sign in with your Employee Code and password (or shared tablet kiosk), pick your language (10 Indian languages), tap 1–5 icon buttons, and optionally speak your suggestion.
          </div>
          <div>
            <strong className="text-slate-900">Site, Project, Dept &amp; Regional Leads:</strong> Sign in with Employee Code, password, and Authenticator TOTP. Review aggregated scores inside your Admin-assigned boundary only. Raw comments are never visible to managers.
          </div>
          <div>
            <strong className="text-slate-900">HSE, HR &amp; Compliance:</strong> HSE Head reviews cross-site safety/welfare aggregates; HR Head validates blind translated comments stripped of site/dept/date; Auditors and Super Admin inspect immutable access logs across all 12 access levels.
          </div>
        </div>
      </div>
    </div>
  );
};
