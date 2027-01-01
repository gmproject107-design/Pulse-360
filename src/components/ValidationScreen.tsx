import React, { useEffect, useState } from 'react';
import { Check, Lock, Sparkles } from 'lucide-react';
import {
  fetchValidationSample,
  runBatchGeminiClassification,
  submitHumanValidation,
} from '../lib/api';
import { ALLOWED_THEMES } from '../server/orgData';
import type { SentimentLabel, ValidationItem } from '../shared/types';

interface Props {
  minGroupSize: number;
}

export const ValidationScreen: React.FC<Props> = ({ minGroupSize }) => {
  const [items, setItems] = useState<ValidationItem[]>([]);
  const [accuracyPct, setAccuracyPct] = useState(0);
  const [validatedCount, setValidatedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [batchMsg, setBatchMsg] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    fetchValidationSample(minGroupSize)
      .then((res) => {
        setItems(res.items);
        setAccuracyPct(res.accuracyPct);
        setValidatedCount(res.validatedCount);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Access denied.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [minGroupSize]);

  const handleLabel = async (
    item: ValidationItem,
    sentiment: SentimentLabel,
  ) => {
    const out = await submitHumanValidation(
      item.id,
      sentiment,
      item.humanThemes ?? item.aiThemes,
      minGroupSize,
    );
    setItems(out.items);
    setAccuracyPct(out.accuracyPct);
    setValidatedCount(out.validatedCount);
  };

  const handleBatchClassify = async () => {
    setBatchMsg(null);
    try {
      const res = await runBatchGeminiClassification();
      setBatchMsg(
        res.message || `Classified ${res.classifiedCount} pending encrypted comment(s).`,
      );
      load();
    } catch (err) {
      setBatchMsg(err instanceof Error ? err.message : 'Classification failed.');
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Decrypting blind validation sample (AES-256-GCM)...
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Lock className="h-4 w-4 text-teal-600" />
            Blind HR AI Label Validation
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            HR Head/Analyst ONLY. Free-text comments and excerpts are strictly withheld for any group with fewer than 5 responses (even when dashboard threshold is lower). Site, department, region, project, and exact date are stripped server-side before decryption.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-right font-mono text-xs tabular-nums">
            <div className="font-bold text-slate-900">
              {validatedCount === 0 ? 'Not yet audited' : `${accuracyPct}% Agreement`}
            </div>
            <div className="text-[11px] text-slate-500">{validatedCount} audited samples</div>
          </div>
          <button
            type="button"
            onClick={handleBatchClassify}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Sparkles className="h-4 w-4 text-teal-400" />
            Classify Pending via Gemini
          </button>
        </div>
      </div>

      {batchMsg && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">
          {batchMsg}
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          No eligible comments to review. Free-text comments and excerpts are withheld for any group with fewer than 5 responses (only theme counts are shown there).
        </div>
      ) : (
      <div className="space-y-3">
        {items.map((item) => (
          <div
            key={item.id}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
              <span>
                Sample #{item.id} · Lang: {item.language.toUpperCase()} · Site/Dept/Date Redacted
              </span>
              <span>
                AI: <strong className="uppercase text-slate-800">{item.aiSentiment}</strong> ·{' '}
                {item.aiThemes.join(', ')}
              </span>
            </div>

            <p className="mt-2 text-sm text-slate-900">{item.sanitizedComment}</p>
            {item.translatedComment && (
              <p className="mt-1.5 rounded bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                <strong>English Translation:</strong> {item.translatedComment}
              </p>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {(['positive', 'neutral', 'negative'] as SentimentLabel[]).map((s) => {
                  const selected = item.humanSentiment === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => handleLabel(item, s)}
                      className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold capitalize ${
                        selected
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {selected && <Check className="h-3.5 w-3.5" />}
                      {s}
                    </button>
                  );
                })}
              </div>

              <div className="text-[11px] text-slate-500">
                {item.validatedByHr
                  ? item.agreement
                    ? 'Verified: Agrees with AI'
                    : 'Verified: Override recorded'
                  : `Themes pool: ${ALLOWED_THEMES.length} EPC categories`}
              </div>
            </div>
          </div>
        ))}
      </div>
      )}
    </div>
  );
};
