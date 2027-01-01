import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Compass,
  HardHat,
  HeartHandshake,
  IndianRupee,
  Languages,
  Lock,
  Megaphone,
  Mic,
  MicOff,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Smile,
  Sparkles,
  TrendingUp,
  Utensils,
  Wrench,
  Clock,
  Frown,
  Meh,
  AlertOctagon,
  Building2,
} from 'lucide-react';
import type { PublicOrgPayload } from '../lib/api';
import { submitSurvey, submitUrgentEscalation } from '../lib/api';
import { recordParticipationReceiptInFirestore } from '../lib/firebase';
import { SURVEY_I18N } from '../lib/i18n';
import { SearchableDepartmentSelect } from './SearchableDepartmentSelect';
import type {
  Cadence,
  DimensionKey,
  StaffCategory,
  SupportedLanguage,
  SurveyRatings,
  UrgentSafetyEscalation,
  UserSessionProfile,
} from '../shared/types';

interface Props {
  org: PublicOrgPayload;
  profile: UserSessionProfile;
  alreadySubmitted: boolean;
  initialLanguage?: SupportedLanguage;
  onSurveySubmitted: () => void;
}

const DIM_ICONS: Record<DimensionKey, React.ComponentType<{ className?: string }>> = {
  workload: Clock,
  leadershipCommunication: Megaphone,
  organisationalChange: Compass,
  recognition: Award,
  siteConditions: Building2,
  safety: HardHat,
  welfareFacilities: Utensils,
  toolsMaterialAvailability: Wrench,
  wagePaymentTimeliness: IndianRupee,
  careerGrowth: TrendingUp,
  overallEngagement: HeartHandshake,
};

const RATING_FACES: Array<{
  val: number;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  activeClass: string;
}> = [
  { val: 1, label: '1', Icon: AlertOctagon, activeClass: 'border-rose-600 bg-rose-600 text-white' },
  { val: 2, label: '2', Icon: Frown, activeClass: 'border-orange-500 bg-orange-500 text-white' },
  { val: 3, label: '3', Icon: Meh, activeClass: 'border-amber-500 bg-amber-500 text-white' },
  { val: 4, label: '4', Icon: Smile, activeClass: 'border-teal-600 bg-teal-600 text-white' },
  { val: 5, label: '5', Icon: Sparkles, activeClass: 'border-emerald-700 bg-emerald-700 text-white' },
];

const INITIAL_RATINGS: SurveyRatings = {
  workload: 0,
  leadershipCommunication: 0,
  organisationalChange: 0,
  recognition: 0,
  siteConditions: 0,
  safety: 0,
  welfareFacilities: 0,
  toolsMaterialAvailability: 0,
  wagePaymentTimeliness: 0,
  careerGrowth: 0,
  overallEngagement: 0,
};

export const SurveyScreen: React.FC<Props> = ({
  org,
  profile,
  alreadySubmitted,
  initialLanguage,
  onSurveySubmitted,
}) => {
  // Read QR deep-link params if present (?site=...&project=...&lang=...)
  const searchParams = useMemo(
    () => new URLSearchParams(typeof window !== 'undefined' ? window.location.search : ''),
    [],
  );

  const initialLang = ((): SupportedLanguage => {
    const qLang = searchParams.get('lang') as SupportedLanguage | null;
    if (qLang && org.languages.some((l) => l.code === qLang)) return qLang;
    if (initialLanguage && org.languages.some((l) => l.code === initialLanguage)) {
      return initialLanguage;
    }
    return org.languages[0]?.code ?? 'en';
  })();

  const initialSite = (() => {
    const qSite = searchParams.get('site');
    if (qSite && org.sites.some((s) => s.name === qSite)) return qSite;
    return org.sites[0]?.name ?? 'Mumbai Head Office';
  })();

  const [language, setLanguage] = useState<SupportedLanguage>(initialLang);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [site, setSite] = useState(initialSite);
  const activeDepartments = useMemo(
    () => org.departments.filter((d) => d.active),
    [org.departments],
  );
  const [department, setDepartment] = useState(
    activeDepartments.find((d) => d.name === 'Construction/Execution')?.name ??
      activeDepartments[0]?.name ??
      'HR',
  );
  useEffect(() => {
    if (activeDepartments.length > 0 && !activeDepartments.some((d) => d.name === department)) {
      setDepartment(activeDepartments[0].name);
    }
  }, [activeDepartments, department]);
  const matchingProjects = useMemo(
    () => org.projects.filter((p) => p.site === site),
    [org.projects, site],
  );
  const [projectId, setProjectId] = useState(
    searchParams.get('project') || matchingProjects[0]?.id || org.projects[0]?.id || '',
  );
  const [staffCategory, setStaffCategory] = useState<StaffCategory>(org.staffCategories[0]);
  const [cadence, setCadence] = useState<Cadence>('monthly');
  const [ratings, setRatings] = useState<SurveyRatings>({ ...INITIAL_RATINGS });
  const [comment, setComment] = useState('');

  // Voice-to-text state (browser SpeechRecognition; audio never stored)
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  // QR poster modal
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  // Urgent safety / harassment escalation modal
  const [showUrgentModal, setShowUrgentModal] = useState(false);
  const [urgentCategory, setUrgentCategory] =
    useState<UrgentSafetyEscalation['category']>('Imminent Site Hazard');
  const [urgentReceipt, setUrgentReceipt] = useState<UrgentSafetyEscalation | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    receiptHash: string;
    periodKey: string;
    redactionsApplied: number;
    encryptedAtRestAlg: string | null;
    aiStatus: string;
    aiSentiment: string | null;
    aiThemes: string[];
    translatedComment: string | null;
    aiNotice: string | null;
  } | null>(null);

  useEffect(() => {
    if (matchingProjects.length > 0 && !matchingProjects.some((p) => p.id === projectId)) {
      setProjectId(matchingProjects[0].id);
    }
  }, [matchingProjects, projectId]);

  useEffect(() => {
    if (!showQrModal) return;
    const base = typeof window !== 'undefined' ? window.location.origin : 'https://pulse360.app';
    const qrUrl = `${base}/?site=${encodeURIComponent(site)}&project=${encodeURIComponent(projectId)}&lang=${language}`;
    void QRCode.toDataURL(qrUrl, { width: 240, margin: 2 }).then(setQrDataUrl);
  }, [showQrModal, site, projectId, language]);

  const copy = SURVEY_I18N[language] ?? SURVEY_I18N.en;
  const activeQuestions = useMemo(() => {
    const active = org.surveyQuestions?.filter((q) => q.active);
    if (active && active.length > 0) return active;
    return (Object.keys(copy.dimensions) as DimensionKey[]).map((id) => ({
      id,
      label: copy.dimensions[id],
      prompt: '',
      active: true,
    }));
  }, [org.surveyQuestions, copy.dimensions]);
  const dimensionOrder = activeQuestions.map((q) => q.id);

  const toggleVoiceDictation = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };

    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setVoiceNote(
        'Browser speech-to-text is unavailable on this device. Please type or use your mobile keyboard mic.',
      );
      return;
    }

    const langCfg = org.languages.find((l) => l.code === language);
    const rec = new SpeechCtor();
    rec.lang = langCfg?.speechLocale ?? 'en-IN';
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (event) => {
      const parts: string[] = [];
      for (let i = 0; i < event.results.length; i++) {
        parts.push(event.results[i][0].transcript);
      }
      const spoken = parts.join(' ').trim();
      if (spoken) {
        setComment((prev) => (prev ? `${prev} ${spoken}` : spoken));
      }
    };
    rec.onerror = () => {
      setListening(false);
      setVoiceNote('Microphone capture cancelled or unavailable.');
    };
    rec.onend = () => {
      setListening(false);
    };
    recognitionRef.current = rec;
    setVoiceNote('Listening locally in browser — audio is never saved or uploaded.');
    setListening(true);
    rec.start();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!consentAccepted) {
      setError('Please confirm voluntary consent before submitting.');
      return;
    }
    const missing = dimensionOrder.find((d) => ratings[d] < 1 || ratings[d] > 5);
    if (missing) {
      setError(`Please select a 1–5 rating for "${copy.dimensions[missing]}".`);
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitSurvey({
        consentAccepted,
        site,
        department,
        projectId,
        staffCategory,
        language,
        cadence,
        ratings,
        comment,
      });
      // Also record unlinked participation receipt in Firestore when signed in via Firebase Auth
      if (profile.authMethod === 'firebase_employee_id') {
        await recordParticipationReceiptInFirestore(profile.uid, cadence, res.periodKey).catch(
          () => {},
        );
      }
      setReceipt(res);
      onSurveySubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit survey.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUrgentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const out = await submitUrgentEscalation({ category: urgentCategory, site });
      setUrgentReceipt(out);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Urgent routing error.');
    }
  };

  const resetForNextSubmission = () => {
    setReceipt(null);
    setConsentAccepted(false);
    setRatings({ ...INITIAL_RATINGS });
    setComment('');
    setError(null);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-20 md:pb-8">
      {/* Top Language & QR Entry Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 sm:text-xl">
              {copy.surveyTitle}
            </h2>
            <p className="mt-1 text-xs text-slate-600 sm:text-sm">
              {copy.surveySubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowQrModal(true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <QrCode className="h-4 w-4 text-teal-600" />
            Site QR Entry
          </button>
        </div>

        {/* 10 Indian Languages Selector */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Languages className="h-3.5 w-3.5 text-teal-600" />
            Language / भाषा (10 Indian Languages)
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
            {org.languages.map((lang) => (
              <button
                key={lang.code}
                type="button"
                onClick={() => setLanguage(lang.code)}
                className={`min-h-[44px] rounded-lg border px-2 py-1.5 text-left text-xs transition ${
                  language === lang.code
                    ? 'border-slate-900 bg-slate-900 font-semibold text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                }`}
              >
                <div className="truncate">{lang.nativeName}</div>
                <div
                  className={`text-[10px] ${
                    language === lang.code ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  {lang.name}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {org.reminderConfig?.enabled && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-700 shadow-sm">
          <span className="font-semibold text-slate-900">
            Reminder ({org.reminderConfig.scheduleLabel}):
          </span>{' '}
          {org.reminderConfig.messageTemplate}
        </div>
      )}

      {/* Urgent Safety / Harassment Channel Notice (Never mixed into pulse comments) */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <p className="text-xs font-medium leading-relaxed text-amber-950">
            {copy.urgentSafetyBanner}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setUrgentReceipt(null);
            setShowUrgentModal(true);
          }}
          className="min-h-[44px] shrink-0 rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800"
        >
          {copy.urgentSafetyAction}
        </button>
      </div>

      {alreadySubmitted && !receipt && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 p-4 text-xs text-teal-900">
          <strong>Participation Recorded:</strong> Your isolated participation receipt shows a check-in was already recorded for this period. It contains zero link to your answers. You may still submit voluntary feedback for another cadence or site below.
        </div>
      )}

      {receipt ? (
        <div className="space-y-4 rounded-xl border border-emerald-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3 text-emerald-700">
            <CheckCircle2 className="h-7 w-7" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Anonymous Pulse Submitted & Encrypted
              </h3>
              <p className="text-xs text-slate-600">
                Stored with zero personal identifiers, IP, phone, or device fingerprint.
              </p>
            </div>
          </div>

          <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2">
            <div>
              <div className="text-slate-500">Unlinked Participation Receipt</div>
              <div className="mt-0.5 font-mono font-semibold text-slate-900">
                {receipt.periodKey} · #{receipt.receiptHash}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Comment Protection</div>
              <div className="mt-0.5 font-mono font-semibold text-slate-900">
                {receipt.encryptedAtRestAlg
                  ? `${receipt.encryptedAtRestAlg.toUpperCase()} (${receipt.redactionsApplied} PII redactions)`
                  : 'No free-text comment'}
              </div>
            </div>
            {receipt.aiStatus !== 'none' && (
              <div className="sm:col-span-2">
                <div className="text-slate-500">Server-Side AI Translation & Labeling</div>
                <div className="mt-0.5 text-slate-800">
                  {receipt.aiStatus === 'labeled'
                    ? `Sentiment: ${receipt.aiSentiment} · Themes: ${receipt.aiThemes.join(', ')}${
                        receipt.translatedComment ? ` · Translated: "${receipt.translatedComment}"` : ''
                      }`
                    : receipt.aiNotice || 'Queued for server-side classification.'}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={resetForNextSubmission}
            className="min-h-[48px] w-full rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800"
          >
            {profile.sharedDeviceMode
              ? 'Clear Screen for Next Site Worker'
              : 'Submit Another Voluntary Check-In'}
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Consent */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-teal-600" />
              {copy.consentHeading}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              {copy.consentBody}
            </p>
            <div className="mt-2.5 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-[11px] leading-relaxed text-teal-950">
              <strong>Anonymity notice:</strong> Results may be visible for small groups (including fewer than 5 responses, marked &ldquo;Small sample, interpret with care&rdquo;), and no individual answers, identities, exact submission times, or comments below 5 responses are shown.
            </div>
            <label className="mt-3 flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-900">
              <input
                id="survey-consent-checkbox"
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="h-5 w-5 rounded border-slate-300 text-slate-900"
              />
              <span>{copy.consentCheckbox}</span>
            </label>
          </div>

          {/* Site / Dept / Project / Category */}
          <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 sm:p-5">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {copy.siteLabel}
              </label>
              <select
                value={site}
                onChange={(e) => setSite(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {org.sites.filter((s) => s.active).map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name} ({s.region})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {copy.projectLabel}
              </label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {(matchingProjects.length > 0 ? matchingProjects : org.projects)
                  .filter((p) => p.active)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {copy.deptLabel}
              </label>
              <div className="mt-1.5">
                <SearchableDepartmentSelect
                  value={department}
                  onChange={setDepartment}
                  departments={activeDepartments}
                  departmentGroups={org.departmentGroups}
                  allowOtherRequest
                  requestContext="survey"
                  testId="survey-department-select"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {copy.staffCategoryLabel}
              </label>
              <select
                value={staffCategory}
                onChange={(e) => setStaffCategory(e.target.value as StaffCategory)}
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {org.staffCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <div className="mb-1.5 text-xs font-semibold text-slate-700">
                {copy.cadenceLabel}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['weekly', 'monthly'] as Cadence[]).map((cad) => (
                  <button
                    key={cad}
                    type="button"
                    onClick={() => setCadence(cad)}
                    className={`min-h-[44px] rounded-lg border px-3 py-2 text-xs font-semibold capitalize ${
                      cadence === cad
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    {cad} Pulse
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 11 Large Icon Rating Questions */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 text-xs text-slate-500">
              <span>{copy.scaleLow}</span>
              <span>{copy.scaleHigh}</span>
            </div>

            {activeQuestions.map((q, idx) => {
              const dim = q.id;
              const DimIcon = DIM_ICONS[dim];
              const current = ratings[dim];
              const titleText =
                language === 'en' ? q.label || copy.dimensions[dim] : copy.dimensions[dim];
              return (
                <div
                  key={dim}
                  className="rounded-lg border border-slate-100 bg-slate-50/70 p-3"
                >
                  <div className="mb-2.5 flex flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <DimIcon className="h-4 w-4 shrink-0 text-teal-700" />
                      <span className="text-xs font-semibold text-slate-900 sm:text-sm">
                        {idx + 1}. {titleText}
                      </span>
                    </div>
                    {language === 'en' && q.prompt && (
                      <p className="pl-6 text-[11px] text-slate-500">{q.prompt}</p>
                    )}
                  </div>
                  <div className="grid grid-cols-5 gap-2">
                    {RATING_FACES.map(({ val, label, Icon, activeClass }) => {
                      const active = current === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          aria-label={`${titleText} rating ${val}`}
                          onClick={() =>
                            setRatings((prev) => ({ ...prev, [dim]: val }))
                          }
                          className={`flex min-h-[48px] flex-col items-center justify-center rounded-lg border text-xs font-bold transition ${
                            active
                              ? activeClass
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                          <span className="mt-0.5 tabular-nums">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Comment + Voice-to-Text */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-900">
                {copy.commentLabel}
              </label>
              <button
                type="button"
                onClick={toggleVoiceDictation}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  listening
                    ? 'bg-rose-600 text-white'
                    : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                {listening ? (
                  <>
                    <MicOff className="h-4 w-4" />
                    {copy.voiceStop}
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4 text-teal-600" />
                    {copy.voiceStart}
                  </>
                )}
              </button>
            </div>

            {voiceNote && (
              <p className="mt-1.5 text-[11px] text-teal-700">{voiceNote}</p>
            )}

            <textarea
              rows={3}
              maxLength={1500}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={copy.commentPlaceholder}
              className="mt-2.5 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
              <span className="flex items-center gap-1">
                <Lock className="h-3 w-3" />
                PII scrubbed & AES-256-GCM encrypted · Audio never stored
              </span>
              <span className="tabular-nums">{comment.length}/1500</span>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[50px] w-full rounded-xl bg-slate-900 px-5 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting ? 'Encrypting & Submitting...' : copy.submitCta}
          </button>
        </form>
      )}

      {/* QR Code Poster Modal */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-center shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Site QR Survey Entry
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              {site} · {projectId} · {org.languages.find((l) => l.code === language)?.name}
            </p>
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt="Site Survey QR Code"
                className="mx-auto my-4 h-52 w-52 rounded-lg border border-slate-200 p-2"
              />
            )}
            <p className="text-[11px] text-slate-500">
              Workers scan at site gate or muster room to open Pulse360 directly in their chosen language.
            </p>
            <button
              type="button"
              onClick={() => setShowQrModal(false)}
              className="mt-4 min-h-[44px] w-full rounded-lg bg-slate-900 py-2 text-sm font-semibold text-white"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Urgent Safety / Harassment Modal */}
      {showUrgentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center gap-2 text-amber-700">
              <ShieldAlert className="h-5 w-5" />
              <h3 className="text-base font-bold text-slate-900">
                Urgent Safety & POSH Reporting Channel
              </h3>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Imminent site hazards, harassment (POSH), and wage non-payment emergencies are routed to dedicated response desks immediately and are NEVER stored in anonymous pulse comments.
            </p>

            {urgentReceipt ? (
              <div className="mt-4 space-y-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs">
                <div className="font-bold text-emerald-900">
                  Escalation Reference: {urgentReceipt.referenceCode}
                </div>
                <div className="text-emerald-800">
                  Routed to: {urgentReceipt.routingChannel}
                </div>
                <button
                  type="button"
                  onClick={() => setShowUrgentModal(false)}
                  className="min-h-[44px] w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleUrgentSubmit} className="mt-4 space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Issue Category
                  </label>
                  <select
                    value={urgentCategory}
                    onChange={(e) =>
                      setUrgentCategory(
                        e.target.value as UrgentSafetyEscalation['category'],
                      )
                    }
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="Imminent Site Hazard">Imminent Site Hazard</option>
                    <option value="Harassment / POSH">Harassment / POSH</option>
                    <option value="Wage Non-Payment Crisis">Wage Non-Payment Crisis</option>
                    <option value="Welfare Emergency">Welfare Emergency</option>
                  </select>
                </div>
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowUrgentModal(false)}
                    className="min-h-[44px] flex-1 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[44px] flex-1 rounded-lg bg-amber-700 text-xs font-semibold text-white hover:bg-amber-800"
                  >
                    Route Immediately
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
