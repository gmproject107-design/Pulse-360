import { GoogleGenAI } from '@google/genai';
import type { SentimentLabel, SupportedLanguage } from '../shared/types.ts';
import { ALLOWED_THEMES, LANGUAGES } from './orgData.ts';

let cachedAi: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.',
    );
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAi;
}

export interface CommentTranslationAndLabelResult {
  translatedEnglish: string | null;
  sentiment: SentimentLabel;
  themes: string[];
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${ms}ms.`));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Translates regional Indian language comments (Hindi, Marathi, Gujarati, Tamil, Telugu,
 * Kannada, Malayalam, Bengali, Odia) into English and classifies sentiment + EPC themes
 * as strict JSON via Gemini Interactions API on the server.
 */
export async function translateAndLabelCommentWithGemini(
  sanitizedComment: string,
  language: SupportedLanguage,
): Promise<CommentTranslationAndLabelResult> {
  const ai = getAiClient();
  const langName = LANGUAGES.find((l) => l.code === language)?.name ?? 'English';

  const interaction = await withTimeout(
    ai.interactions.create({
      model: 'gemini-4-hydrogen',
      store: false,
      system_instruction:
        'You are an HR & HSE analytics classifier for an Indian construction/EPC organisation. ' +
        'Translate the PII-scrubbed comment into concise neutral English if it is not already in English (otherwise return null for translatedEnglish), ' +
        'and classify sentiment ("positive", "neutral", or "negative") plus 1 to 3 themes selected strictly from: ' +
        ALLOWED_THEMES.join(', ') +
        '. Never infer identity, site, or person names.',
      input: `Language: ${langName}\nPII-scrubbed comment:\n"${sanitizedComment}"`,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            translatedEnglish: {
              type: 'string',
              description: 'Concise English translation if non-English, or empty string if already English',
            },
            sentiment: {
              type: 'string',
              description: 'One of positive, neutral, negative',
            },
            themes: {
              type: 'array',
              items: { type: 'string' },
              description: '1 to 3 relevant themes from the allowed list',
            },
          },
          required: ['sentiment', 'themes'],
        },
      },
    }),
    8000,
    'Gemini translation and classification',
  );

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('Empty response from Gemini classifier.');
  }

  const parsed = JSON.parse(raw) as {
    translatedEnglish?: string;
    sentiment?: string;
    themes?: string[];
  };

  const sentiment: SentimentLabel =
    parsed.sentiment === 'positive' ||
    parsed.sentiment === 'negative' ||
    parsed.sentiment === 'neutral'
      ? parsed.sentiment
      : 'neutral';

  const validThemes = (Array.isArray(parsed.themes) ? parsed.themes : [])
    .filter((t) => ALLOWED_THEMES.includes(t))
    .slice(0, 3);

  const translatedEnglish =
    language !== 'en' &&
    typeof parsed.translatedEnglish === 'string' &&
    parsed.translatedEnglish.trim()
      ? parsed.translatedEnglish.trim()
      : null;

  return {
    translatedEnglish,
    sentiment,
    themes: validThemes.length > 0 ? validThemes : ['Site & Camp Conditions'],
  };
}

export interface AggregateSummaryInput {
  scopeSummary: string;
  totalResponses: number;
  participationPct: number;
  overallMean: number | null;
  overallCiLower: number | null;
  overallCiUpper: number | null;
  sentimentBreakdown: { positive: number; neutral: number; negative: number };
  topThemes: Array<{ theme: string; count: number; sharePct: number }>;
  visibleSites: Array<{
    name: string;
    mean: number;
    ciLower: number;
    ciUpper: number;
    responseRate: number;
  }>;
  suppressedCount: number;
  rolledUpCount: number;
  activeAlerts: Array<{
    groupName: string;
    dimension: string;
    delta: number;
    pValue: number;
  }>;
}

/**
 * Drafts an executive briefing strictly from privacy-checked aggregate statistics.
 */
export async function draftAggregateSummaryWithGemini(
  aggregates: AggregateSummaryInput,
): Promise<string> {
  const ai = getAiClient();

  const interaction = await withTimeout(
    ai.interactions.create({
      model: 'gemini-4-hydrogen',
      store: false,
      system_instruction:
        'You are an organizational people & HSE analytics advisor for an Indian construction/EPC company. ' +
        'Write a concise 3-to-4 sentence executive briefing based strictly on the provided aggregate JSON. ' +
        'Highlight statistically significant shifts, safety/welfare priorities, response coverage, and suppressed/rolled-up small-group caveats without inventing numbers or referring to individuals.',
      input: `Aggregate Metrics JSON:\n${JSON.stringify(aggregates, null, 2)}`,
      generation_config: {
        thinking_level: 'low',
      },
    }),
    10000,
    'Gemini aggregate summary',
  );

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Empty response from Gemini aggregate summary.');
  }
  return text;
}
